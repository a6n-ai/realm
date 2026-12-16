// D1 sibling of customer-payouts.service.ts: the read side of Wallet -> Give coins (the filter-driven review table).
//
// awardCustomerBroadcast (the coin credit) is one atomic batch with no re-run guard, as in Postgres: every press is a new grant with a new run id.
import { ValidationError } from "@foundry/commons";
import { and, inArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks, commit, type Stmt } from "@/lib/menu/batch.d1";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { DEFAULT_GRANT_REASON, walletCreditedDefaults } from "@/lib/notifications/wallet-credited-template.pure";
import { grantCreditStmts, grantedUserIds } from "@/lib/wallet/wallet.d1";
import { appTodayIso } from "@/lib/dates/today";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export const MAX_REVIEW_ROWS = 2000;
export type RevenueOp = ">" | "<" | "=";

export type PayoutCandidateFilters = {
  accountPublicId?: string | null;
  revenueOp?: RevenueOp | null;
  revenueValue?: number | null;
  startDateFrom?: string | null;
  startDateTo?: string | null;
  city?: string | null;
  lastTiffinFrom?: string | null;
  lastTiffinTo?: string | null;
  lapsed?: boolean | null;
  lapsedFrom?: string | null;
  lapsedTo?: string | null;
  userIds?: string[];
};

export type PayoutCandidate = { publicId: string; name: string | null; phone: string | null; email: string | null; revenue: string; firstOrderDate: string; lastTiffin: string | null; walletCoins: number };

const scope = (alias: string, visible: Visible): SQL =>
  visible === "all" ? sql`1 = 1` : sql`${sql.raw(alias)}.organization_id in (select value from json_each(${JSON.stringify(visible)}))`;

/** Cities of the orders the caller can see. */
export async function listOrderCities(db: Db, visible: Visible): Promise<string[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db.all<{ city: string }>(sql`select distinct o.city as city from orders o where ${scope("o", visible)} order by o.city`);
  return rows.map((r) => r.city);
}

/**
 * Customers with at least one order the caller can see: their first start date, net revenue (payment credits minus refund debits), latest
 * plan's last tiffin and spendable coins. Every figure is computed from the visible organizations' orders only, so a customer who also
 * orders from a client the caller cannot see shows no number from it, and the "later plan" test (lapsed) ignores it too.
 * Revenue is read in cents (D1 stores money as integer cents) and returned as "12.50".
 */
export async function listPayoutCandidates(db: Db, visible: Visible, filters: PayoutCandidateFilters, { limit = MAX_REVIEW_ROWS, now = Date.now(), timezone = "America/Toronto" }: { limit?: number; now?: number; timezone?: string } = {}): Promise<{ rows: PayoutCandidate[]; total: number }> {
  if (noVisibleOrgs(visible)) return { rows: [], total: 0 };
  const where: SQL[] = [sql`u.role = 'user'`, customerVisible(sql`u.id`, visible)];
  if (filters.lastTiffinFrom) where.push(sql`lp.last_tiffin >= ${filters.lastTiffinFrom}`);
  if (filters.lastTiffinTo) where.push(sql`lp.last_tiffin <= ${filters.lastTiffinTo}`);
  if (filters.lapsed || filters.lapsedFrom || filters.lapsedTo) {
    where.push(sql`lp.last_tiffin < ${appTodayIso(timezone, now)}`, sql`not lp.renewed`);
    if (filters.lapsedFrom) where.push(sql`lp.last_tiffin >= ${filters.lapsedFrom}`);
    if (filters.lapsedTo) where.push(sql`lp.last_tiffin <= ${filters.lapsedTo}`);
  }
  if (filters.userIds) {
    if (!filters.userIds.length) return { rows: [], total: 0 };
    // Bound as one JSON parameter: an id list is not limited by the 100-parameter cap.
    where.push(sql`u.id in (select value from json_each(${JSON.stringify(filters.userIds)}))`);
  }
  if (filters.accountPublicId) where.push(sql`u.id = ${filters.accountPublicId}`);
  if (filters.startDateFrom) where.push(sql`oa.first_order_date >= ${filters.startDateFrom}`);
  if (filters.startDateTo) where.push(sql`oa.first_order_date <= ${filters.startDateTo}`);
  if (filters.city) where.push(sql`exists (select 1 from ord c where c.user_id = u.id and c.city = ${filters.city})`);
  if (filters.revenueOp && filters.revenueValue != null) {
    const cents = Math.round(filters.revenueValue * 100);
    const rev = sql`coalesce(ra.revenue, 0)`;
    where.push(filters.revenueOp === ">" ? sql`${rev} > ${cents}` : filters.revenueOp === "<" ? sql`${rev} < ${cents}` : sql`${rev} = ${cents}`);
  }
  const rows = await db.all<{ id: string; name: string | null; phone: string | null; email: string | null; revenue: number; first_order_date: string; last_tiffin: string | null; wallet: number; total: number }>(sql`
    with ord as (select o.* from orders o where ${scope("o", visible)}),
    oa as (select user_id, min(start_date) as first_order_date from ord group by user_id),
    ra as (select l.user_id as user_id,
        coalesce(sum(case when l.type = 'payment' then l.amount else 0 end), 0) - coalesce(sum(case when l.type = 'refund' then l.amount else 0 end), 0) as revenue
      from ledger_entries l join ord on ord.id = l.order_id group by l.user_id),
    wa as (select user_id, cast(coalesce(sum(case when direction = 'credit' then coins else -coins end), 0) as integer) as coins
      from wallet_ledger where reserved_until is null or reserved_until > ${now} group by user_id),
    lp as (select user_id, last_tiffin, renewed from (
        select o.user_id as user_id,
          (select max(d.delivery_date) from deliveries d where d.order_id = o.id and d.status <> 'cancelled') as last_tiffin,
          exists (select 1 from ord n where n.user_id = o.user_id and n.id <> o.id and n.status in ('pending', 'waitlisted', 'active', 'paused', 'completed')
            and n.start_date > o.start_date
            and coalesce((select max(nd.delivery_date) from deliveries nd where nd.order_id = n.id and nd.status <> 'cancelled'), '9999-12-31')
              >= coalesce((select max(d2.delivery_date) from deliveries d2 where d2.order_id = o.id and d2.status <> 'cancelled'), '0001-01-01')) as renewed,
          row_number() over (partition by o.user_id order by o.start_date desc, o.created_at desc) as rn
        from ord o where o.status in ('active', 'paused', 'completed')) where rn = 1)
    select u.id as id, u.name as name, u.phone as phone, u.email as email, coalesce(ra.revenue, 0) as revenue, oa.first_order_date as first_order_date,
      lp.last_tiffin as last_tiffin, coalesce(wa.coins, 0) as wallet, count(*) over () as total
    from users u join oa on oa.user_id = u.id left join ra on ra.user_id = u.id left join lp on lp.user_id = u.id left join wa on wa.user_id = u.id
    where ${sql.join(where, sql` and `)} order by u.name limit ${limit}`);
  return {
    rows: rows.map((r) => ({ publicId: r.id, name: r.name, phone: r.phone, email: r.email, revenue: (r.revenue / 100).toFixed(2), firstOrderDate: r.first_order_date, lastTiffin: r.last_tiffin, walletCoins: r.wallet })),
    total: rows[0]?.total ?? 0,
  };
}

/**
 * Wallet -> Give coins: one batch holds every credit and its notice, so no half-done run exists. Only customers `visible` reaches are paid
 * (the rest are dropped, never named). The wallet cap is checked inside each credit statement (see grantCreditStmts), so a balance that moves
 * during the grant cannot push a wallet past it; a notice whose credit did not land is deleted in the same batch. `awarded`/`capped` count
 * what actually landed. No re-run guard: pressing again pays again.
 */
export async function awardCustomerBroadcast(
  db: Db,
  visible: Visible,
  userIds: string[],
  coins: number,
  memo: string | undefined,
  actorId: string | null,
  fx: { now?: number; /** A client-made id for this press: a retry or double submit with the same id pays nobody twice and reports the first outcome. */ requestId?: string; /** The wallet ceiling (Coin Rate page); null is unlimited. */ walletCap?: () => Promise<number | null> } = {},
): Promise<{ awarded: number; coinsPerCustomer: number; capped: number }> {
  if (coins <= 0 || userIds.length === 0) return { awarded: 0, coinsPerCustomer: coins, capped: 0 };
  if (!Number.isInteger(coins)) throw new ValidationError("Coins must be a whole number");
  if (noVisibleOrgs(visible)) return { awarded: 0, coinsPerCustomer: coins, capped: 0 };

  const people: { id: string; email: string | null; phone: string | null; notifyEmail: boolean | null; locale: string | null }[] = [];
  for (const slice of chunks([...new Set(userIds)])) {
    people.push(...(await db.select({ id: s.users.id, email: s.users.email, phone: s.users.phone, notifyEmail: s.users.notifyEmail, locale: s.users.locale }).from(s.users)
      .where(and(inArray(s.users.id, slice), customerVisible(sql`${s.users.id}`, visible)))));
  }
  if (people.length === 0) return { awarded: 0, coinsPerCustomer: coins, capped: 0 };

  const at = fx.now ?? Date.now();
  const cap = (await fx.walletCap?.()) ?? null;
  if (fx.requestId !== undefined && !/^[A-Za-z0-9_-]{8,64}$/.test(fx.requestId)) throw new ValidationError("Invalid request id");
  const run = fx.requestId ?? crypto.randomUUID();
  const prefix = `broadcast:${run}:`;
  const reason = memo?.trim() || DEFAULT_GRANT_REASON;
  const copy = walletCreditedDefaults(coins, reason);
  const stmts: Stmt[] = grantCreditStmts({ userIds: people.map((p) => p.id), coins, memo: memo?.trim() || "Manual customer payout", actorId, at, cap, prefix });
  for (const p of people) {
    stmts.push(...(await noticeStatementsD1(db, { event: "wallet_credited", recipientId: p.id, ...copy, href: "/me/wallet", data: { wallet: { coins: String(coins), reason } }, dedupeKey: `${prefix}${p.id}` }, { now: at, user: p })));
  }
  if (cap !== null) {
    stmts.push({
      sql: `DELETE FROM relay_outbox WHERE idempotency_key >= ?1 AND idempotency_key < ?2
        AND NOT EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.source_type = 'manual_broadcast' AND w.user_id = relay_outbox.recipient_id AND w.source_id = ?3 || relay_outbox.recipient_id)`,
      params: [prefix, `${prefix.slice(0, -1)};`, prefix],
    });
  }
  await commit(db, stmts, () => new ValidationError("Coins could not be given"));

  const awarded = (await grantedUserIds(db, prefix)).length;
  return { awarded, coinsPerCustomer: coins, capped: people.length - awarded };
}

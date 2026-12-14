// D1 sibling of customer-payouts.service.ts: the read side of Wallet -> Give coins (the filter-driven review table).
//
// NOT PORTED: awardCustomerBroadcast (the coin credit). It is a money write with open decisions, listed in the commit message and the
// report: one batch or chunks for up to 2000 customers, what a crash half way does to a rerun (Postgres paid in one transaction and
// had no re-run guard on purpose), and whether the wallet-cap check (filterUnderCap) must move inside each credit statement the way
// creditCoins does it. The existing group-coin path (customer-groups.service.d1 giveGroupCoins) is the pattern to follow once decided.
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { appTodayIso } from "@/lib/dates/today";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope";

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
  visible === "all" ? sql`1 = 1` : sql`${sql.raw(alias)}.organization_id in (${sql.join(visible.map((o) => sql`${o}`), sql`, `)})`;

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


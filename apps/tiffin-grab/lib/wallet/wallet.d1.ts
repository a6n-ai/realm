import { columnResolver, conditionToSql, makePublicId } from "@foundry/database";
import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { ValidationError } from "@foundry/commons";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { appEvent } from "@/db/d1/schema/wallet";
import { assertCustomerVisible } from "@/lib/tenant/customer-scope.d1";
import type { Visible } from "@/lib/tenant/org-scope.d1";
import { coinsUnderCap, earnCoins, earnsOrderCoins } from "@/lib/wallet/earn-coins";
import { getMaxWalletBalance } from "./wallet-settings.d1";

export type BusinessEvent = (typeof appEvent.enumValues)[number];
export type WalletTxRow = {
  publicId: string;
  direction: "credit" | "debit";
  coins: number;
  eventType: BusinessEvent | null;
  sourceType: string;
  memo: string | null;
  orderId: string | null;
  createdAt: number;
};

// Every guard sits inside the write that depends on it (D1 has no interactive transactions, and statements run one at a time),
// so a spend can never overdraw and a replay can never book twice. wallet_ledger's unique (source_type, source_id, event_type)
// does not dedupe rows whose event_type is NULL (redemptions), so those carry an explicit NOT EXISTS.

const newId = makePublicId("wlt");
const newLedgerId = makePublicId("led");
export const COIN_HOLD_TTL_MS = 14 * 24 * 60 * 60 * 1000;

type D1Stmt = { bind(...v: unknown[]): D1Stmt };
type D1Like = { prepare(q: string): D1Stmt; batch(s: D1Stmt[]): Promise<{ results: unknown[] }[]> };
const d1Of = (db: Db) => (db as unknown as { $client: D1Like }).$client;

const SIGNED = sql`CASE WHEN direction = 'credit' THEN coins ELSE -coins END`;
const SPENDABLE_SQL = `(reserved_until IS NULL OR reserved_until > ?)`;

/** Spendable coins: live holds count against the balance, lapsed ones do not. */
export async function balance(db: Db, userId: string, now = Date.now()): Promise<number> {
  const [row] = await db.all<{ bal: number }>(sql`SELECT cast(coalesce(sum(${SIGNED}), 0) as integer) AS bal FROM wallet_ledger WHERE user_id = ${userId} AND (reserved_until IS NULL OR reserved_until > ${now})`);
  return row?.bal ?? 0;
}

export function capRedemption(coins: number, rate: number, orderTotal: number): { coinsSpent: number; currencyValue: number } {
  let currencyValue = Math.min(coins * rate, orderTotal);
  const coinsSpent = Math.ceil(currencyValue / rate - 1e-9);
  currencyValue = Math.min(Number((coinsSpent * rate).toFixed(2)), orderTotal);
  return { coinsSpent, currencyValue };
}

/** Early, friendly rejection only: the spend itself re-checks the balance inside its own statement. */
export async function quoteCoinRedemption(db: Db, args: { userId: string; coins: number; rate: number; cap: number }): Promise<{ coinsSpent: number; currencyValue: number }> {
  if (args.coins <= 0) throw new ValidationError("coins must be positive");
  if (args.coins > (await balance(db, args.userId))) throw new ValidationError("insufficient coins");
  return capRedemption(args.coins, args.rate, args.cap);
}

export type Spend = { userId: string; coins: number; currencyValue: number; orderId: string; memo?: string; reservedUntil: number | null; now: number };
type Sql = { sql: string; params: unknown[] };

/**
 * The debit and its discount row, as plain statements so a caller can put them in its own atomic batch (createOrder does, after the
 * order insert, with `coinSpendAssert`). Both are guarded: no existing redemption for the order, and (debit only) the balance covers it.
 * The discount row follows the debit row it belongs to. A guard that fails inserts nothing and raises nothing.
 */
export function coinSpendSql(a: Spend): [Sql, Sql] {
  const amount = Math.round(a.currencyValue * 100);
  return [
    {
      sql: `
      INSERT INTO wallet_ledger (id, created_at, user_id, direction, source_type, source_id, coins, order_id, memo, reserved_until)
      SELECT ?1, ?2, ?3, 'debit', 'redemption', ?4, ?5, ?4, ?6, ?7
      WHERE NOT EXISTS (SELECT 1 FROM wallet_ledger WHERE source_type = 'redemption' AND source_id = ?4)
        AND (SELECT cast(coalesce(sum(CASE WHEN direction = 'credit' THEN coins ELSE -coins END), 0) AS integer) FROM wallet_ledger WHERE user_id = ?3 AND ${SPENDABLE_SQL.replace("?", "?2")}) >= ?5
      RETURNING id`,
      params: [newId(), a.now, a.userId, a.orderId, a.coins, a.memo ?? (a.reservedUntil ? "checkout redemption (reserved)" : "checkout redemption"), a.reservedUntil],
    },
    {
      sql: `
      INSERT INTO ledger_entries (id, created_at, user_id, order_id, direction, type, amount, memo)
      SELECT ?1, ?2, ?3, ?4, 'debit', 'discount', ?5, 'coin redemption'
      WHERE EXISTS (SELECT 1 FROM wallet_ledger WHERE source_type = 'redemption' AND source_id = ?4 AND user_id = ?3)
        AND NOT EXISTS (SELECT 1 FROM ledger_entries WHERE order_id = ?4 AND type = 'discount' AND memo = 'coin redemption')`,
      params: [newLedgerId(), a.now, a.userId, a.orderId, amount],
    },
  ];
}

/** Last statement of a batch that carries coinSpendSql: SQLite raises "integer overflow" when the debit did not land, which aborts the whole batch. */
export const coinSpendAssert = (orderId: string): Sql => ({
  sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM wallet_ledger WHERE source_type = 'redemption' AND source_id = ?1) THEN 1 ELSE abs(-9223372036854775808) END`,
  params: [orderId],
});

/** Aborts the batch when the spendable balance fell below what the coin quote was sized on; run before coinSpendSql so the debit itself is not counted. */
export const coinBalanceAtLeast = (userId: string, quoted: number, now: number): Sql => ({
  sql: `SELECT CASE WHEN (SELECT cast(coalesce(sum(CASE WHEN direction = 'credit' THEN coins ELSE -coins END), 0) AS integer) FROM wallet_ledger WHERE user_id = ?1 AND (reserved_until IS NULL OR reserved_until > ?2)) >= ?3 THEN 1 ELSE abs(-9223372036854775808) END`,
  params: [userId, now, quoted],
});

async function spend(db: Db, a: Spend): Promise<void> {
  const d1 = d1Of(db);
  const [debit] = await d1.batch(coinSpendSql(a).map((q) => d1.prepare(q.sql).bind(...q.params)));
  if ((debit!.results as unknown[]).length > 0) return;
  const [dup] = await db.all<{ id: string }>(sql`SELECT id FROM wallet_ledger WHERE source_type = 'redemption' AND source_id = ${a.orderId} LIMIT 1`);
  if (dup) throw new ValidationError("coins already redeemed for this order");
  throw new ValidationError(`insufficient coins to ${a.reservedUntil ? "reserve" : "settle"} redemption for order ${a.orderId}: need ${a.coins}, balance ${await balance(db, a.userId, a.now)}`);
}

export async function commitCoinRedemption(db: Db, args: { userId: string; coins: number; currencyValue: number; orderId: string; memo?: string }): Promise<void> {
  await spend(db, { ...args, reservedUntil: null, now: Date.now() });
}

/** Debit with an expiry for a deferred-settlement order; a hold nobody settles stops counting on its own. */
export async function reserveCoinRedemption(db: Db, args: { userId: string; coins: number; currencyValue: number; orderId: string; ttlMs?: number; now?: number }): Promise<{ reservedUntil: number }> {
  if (args.coins <= 0) throw new ValidationError("coins must be positive");
  const now = args.now ?? Date.now();
  const reservedUntil = now + (args.ttlMs ?? COIN_HOLD_TTL_MS);
  await spend(db, { ...args, reservedUntil, now });
  return { reservedUntil };
}

/** Turns a live hold into a permanent debit. The guarded UPDATE is the single winner; a replay reads "none". */
export async function settleCoinReservation(db: Db, args: { userId: string; orderId: string; now?: number }): Promise<{ status: "settled" | "none" | "expired"; coins: number }> {
  const now = args.now ?? Date.now();
  const won = await db.all<{ coins: number }>(sql`UPDATE wallet_ledger SET reserved_until = NULL WHERE user_id = ${args.userId} AND source_type = 'redemption' AND source_id = ${args.orderId} AND reserved_until > ${now} RETURNING coins`);
  if (won[0]) return { status: "settled", coins: won[0].coins };
  const [row] = await db.all<{ coins: number; reserved_until: number | null }>(sql`SELECT coins, reserved_until FROM wallet_ledger WHERE user_id = ${args.userId} AND source_type = 'redemption' AND source_id = ${args.orderId} LIMIT 1`);
  if (!row || row.reserved_until == null) return { status: "none", coins: 0 };
  return { status: "expired", coins: row.coins };
}

/** A lapsed hold's coins went back to the wallet while the order kept its price: take as many again as the balance covers. */
export async function recollectLapsedCoins(db: Db, args: { userId: string; orderId: string; orderRef: string; coins: number }): Promise<{ collected: number; notCollected: number }> {
  const now = Date.now();
  const got = await db.all<{ coins: number }>(sql`
    INSERT INTO wallet_ledger (id, created_at, user_id, direction, source_type, source_id, order_id, coins, memo)
    SELECT ${newId()}, ${now}, ${args.userId}, 'debit', 'redemption_late', ${args.orderRef}, ${args.orderId}, c.n, 'Coins (hold lapsed before payment)'
    FROM (SELECT max(0, min(${args.coins}, (SELECT cast(coalesce(sum(${SIGNED}), 0) as integer) FROM wallet_ledger WHERE user_id = ${args.userId} AND (reserved_until IS NULL OR reserved_until > ${now})))) AS n) c
    WHERE c.n > 0 AND NOT EXISTS (SELECT 1 FROM wallet_ledger WHERE source_type = 'redemption_late' AND source_id = ${args.orderRef})
    RETURNING coins`);
  if (got[0]) return { collected: got[0].coins, notCollected: args.coins - got[0].coins };
  const [prior] = await db.all<{ coins: number }>(sql`SELECT coins FROM wallet_ledger WHERE source_type = 'redemption_late' AND source_id = ${args.orderRef} LIMIT 1`);
  const collected = prior?.coins ?? 0;
  return { collected, notCollected: args.coins - collected };
}

export type Stmt = { sql: string; params: unknown[] };
const runStmt = async <T>(db: Db, q: Stmt): Promise<T[]> => ((await (d1Of(db).prepare(q.sql).bind(...q.params) as unknown as { all(): Promise<{ results: T[] }> }).all()).results);

// A payment that confirmed money on the plan itself (an add-on payment is not part of what the plan was paid).
const PLAN_PAID = `EXISTS (SELECT 1 FROM payments WHERE order_id = ? AND addon_request IS NULL AND status IN ('paid', 'simulated_paid'))`;

/**
 * The two statements that give back the coins held or spent on an order, to run in order (alone or inside a larger atomic batch): the first
 * releases a live hold, the second credits a spend (or a lapsed hold's late take) back, once. After the first has run the hold counts as lapsed,
 * so the second adds nothing for it. `unlessPaid` puts "the plan was never paid" inside both statements, so a settle that lands first wins:
 * a paid order's spent coins stay spent (money back is a refund).
 */
export function reverseCoinRedemptionStmts(args: { userId: string; orderId: string; now?: number; unlessPaid?: boolean }): [Stmt, Stmt] {
  const now = args.now ?? Date.now();
  const unpaid = args.unlessPaid ? ` AND NOT ${PLAN_PAID}` : "";
  const paidParam = args.unlessPaid ? [args.orderId] : [];
  return [
    { sql: `UPDATE wallet_ledger SET reserved_until = ? WHERE user_id = ? AND source_type = 'redemption' AND source_id = ? AND reserved_until > ?${unpaid} RETURNING coins`, params: [now, args.userId, args.orderId, now, ...paidParam] },
    {
      sql: `INSERT INTO wallet_ledger (id, created_at, user_id, direction, source_type, source_id, coins, order_id, memo)
        SELECT ?, ?, ?, 'credit', 'redemption_reversal', ?, x.n, ?, ?
        FROM (SELECT CASE WHEN d.reserved_until IS NULL THEN d.coins
                          ELSE (SELECT cast(coalesce(sum(coins), 0) AS integer) FROM wallet_ledger WHERE user_id = ? AND source_type = 'redemption_late' AND order_id = ?) END AS n
              FROM wallet_ledger d WHERE d.user_id = ? AND d.source_type = 'redemption' AND d.source_id = ? LIMIT 1) x
        WHERE x.n > 0 AND NOT EXISTS (SELECT 1 FROM wallet_ledger WHERE source_type = 'redemption_reversal' AND source_id = ?)${unpaid} RETURNING coins`,
      params: [newId(), now, args.userId, args.orderId, args.orderId, `reverses redemption for order ${args.orderId}`, args.userId, args.orderId, args.userId, args.orderId, args.orderId, ...paidParam],
    },
  ];
}

/** Gives back the coins held or spent on an order: a live hold is released, a spend (or a lapsed hold's late take) is credited back, once. */
export async function reverseCoinRedemption(db: Db, args: { userId: string; orderId: string; unlessPaid?: boolean }): Promise<{ coinsReturned: number }> {
  const [release, credit] = reverseCoinRedemptionStmts(args);
  const released = await runStmt<{ coins: number }>(db, release!);
  if (released[0]) return { coinsReturned: released[0].coins };
  return { coinsReturned: (await runStmt<{ coins: number }>(db, credit!))[0]?.coins ?? 0 };
}

/** Takes back an award once: the reversal row exists only if the credit does, and the unique key stops a second one. */
export const reverseCoinAwardStmt = (args: { userId: string; eventType: string; source: { type: string; id: string } }): Stmt => ({
  sql: `INSERT INTO wallet_ledger (id, created_at, user_id, direction, source_type, source_id, event_type, coins, memo)
    SELECT ?, ?, ?, 'debit', ?, ?, ?, coins, ?
    FROM wallet_ledger WHERE user_id = ? AND source_type = ? AND source_id = ? AND event_type = ?
    ON CONFLICT (source_type, source_id, event_type) DO NOTHING
    RETURNING coins`,
  params: [newId(), Date.now(), args.userId, `${args.source.type}_reversal`, args.source.id, args.eventType, `reverses award (${args.eventType}) for ${args.source.type} ${args.source.id}`, args.userId, args.source.type, args.source.id, args.eventType],
});

export async function reverseCoinAward(db: Db, args: { userId: string; eventType: string; source: { type: string; id: string } }): Promise<{ coinsReturned: number }> {
  return { coinsReturned: (await runStmt<{ coins: number }>(db, reverseCoinAwardStmt(args)))[0]?.coins ?? 0 };
}

/** The one place coins are credited from a business event: the cap check and the idempotent insert are one statement. */
export async function creditCoins(
  db: Db,
  c: { userId: string; coins: number; eventType: string; sourceType: string; sourceId: string; memo: string; orderId?: string; cap: number | null; /** When set, the credit is written only while this payment is still paid. */ requirePaid?: string; /** When set, the credit is refused once this order is cancelled: a cancel's clawback finds nothing to reverse after the fact. */ requireLive?: string },
): Promise<"credited" | "cap" | "already" | "not_paid"> {
  const now = Date.now();
  const ok = await db.all<{ id: string }>(sql`
    INSERT INTO wallet_ledger (id, created_at, user_id, direction, event_type, source_type, source_id, order_id, coins, memo)
    SELECT ${newId()}, ${now}, ${c.userId}, 'credit', ${c.eventType}, ${c.sourceType}, ${c.sourceId}, ${c.orderId ?? null}, ${c.coins}, ${c.memo}
    WHERE (${c.requirePaid ?? null} IS NULL OR EXISTS (SELECT 1 FROM payments WHERE id = ${c.requirePaid ?? null} AND status = 'paid'))
      AND (${c.requireLive ?? null} IS NULL OR NOT EXISTS (SELECT 1 FROM orders WHERE id = ${c.requireLive ?? null} AND status = 'cancelled'))
      AND (${c.cap} IS NULL OR (SELECT cast(coalesce(sum(${SIGNED}), 0) as integer) FROM wallet_ledger WHERE user_id = ${c.userId} AND (reserved_until IS NULL OR reserved_until > ${now})) + ${c.coins} <= ${c.cap})
    ON CONFLICT (source_type, source_id, event_type) DO NOTHING
    RETURNING id`);
  if (ok.length) return "credited";
  const [dup] = await db.all<{ id: string }>(sql`SELECT id FROM wallet_ledger WHERE source_type = ${c.sourceType} AND source_id = ${c.sourceId} AND event_type = ${c.eventType} LIMIT 1`);
  if (dup) return "already";
  if (c.requirePaid) {
    const [p] = await db.all<{ status: string }>(sql`SELECT status FROM payments WHERE id = ${c.requirePaid}`);
    if (p?.status !== "paid") return "not_paid";
  }
  if (c.requireLive) {
    const [o] = await db.all<{ status: string }>(sql`SELECT status FROM orders WHERE id = ${c.requireLive}`);
    if (o?.status === "cancelled") return "not_paid";
  }
  return "cap";
}

const GRANT_IDS_PER_STMT = 500;
const prefixEnd = (prefix: string) => prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);

/**
 * Staff grants of one coin amount to many customers (`manual_broadcast`, source id `<prefix><userId>`). One statement per 500 customers, each fed
 * by a single JSON parameter (the 100-parameter cap would allow 90 rows). The wallet cap sits inside the statement, per row, the way
 * creditCoins does it: a balance that moves between a read and the commit can never push a wallet past `cap`. A customer over the cap
 * simply gets no row; count what landed with `grantedUserIds`. Replay-safe per prefix: a customer who already has a row under the prefix is skipped, so a retried request with the same prefix pays nobody twice.
 */
export function grantCreditStmts(a: { userIds: string[]; coins: number; memo: string; actorId: string | null; at: number; cap: number | null; prefix: string }): Stmt[] {
  return Array.from({ length: Math.ceil(a.userIds.length / GRANT_IDS_PER_STMT) }, (_, i) => a.userIds.slice(i * GRANT_IDS_PER_STMT, (i + 1) * GRANT_IDS_PER_STMT)).map((slice) => ({
    sql: `INSERT INTO wallet_ledger (id, created_at, created_by, user_id, direction, source_type, source_id, coins, memo)
      SELECT j.lid, ?1, ?2, j.uid, 'credit', 'manual_broadcast', ?3 || j.uid, ?4, ?5
      FROM (SELECT json_extract(value, '$[0]') AS lid, json_extract(value, '$[1]') AS uid FROM json_each(?6)) j
      WHERE NOT EXISTS (SELECT 1 FROM wallet_ledger x WHERE x.source_type = 'manual_broadcast' AND x.source_id = ?3 || j.uid)
        AND (?7 IS NULL OR (SELECT cast(coalesce(sum(CASE WHEN w.direction = 'credit' THEN w.coins ELSE -w.coins END), 0) AS integer) FROM wallet_ledger w
        WHERE w.user_id = j.uid AND (w.reserved_until IS NULL OR w.reserved_until > ?1)) + ?4 <= ?7)`,
    params: [a.at, a.actorId, a.prefix, a.coins, a.memo, JSON.stringify(slice.map((u) => [newId(), u])), a.cap],
  }));
}

/** Customers a grant actually credited. A range on the unique (source_type, source_id, event_type) index, not LIKE, so it stays indexed. */
export async function grantedUserIds(db: Db, prefix: string): Promise<string[]> {
  const rows = await db.all<{ user_id: string }>(sql`SELECT user_id FROM wallet_ledger WHERE source_type = 'manual_broadcast' AND source_id >= ${prefix} AND source_id < ${prefixEnd(prefix)}`);
  return rows.map((r) => r.user_id);
}

export type AwardableOrder = { id: string; deploymentId: string; userId: string | null; total: string; pricingSnapshot: { taxTotal?: number } | null };
export type AwardConfig = { pct: number; cap: number | null; rate: number | null; currency: string; requirePaid?: string };

/** Credits a paid order's earn-back coins. Never throws for a business reason: a cap or a missing coin value skips the award and notes the order. */
export async function awardOrderCoins(
  db: Db,
  order: AwardableOrder,
  paymentStatus: string | null,
  cfg: AwardConfig,
): Promise<{ coins: number; skipped?: "unpaid" | "off" | "no_rate" | "cap" | "already" }> {
  if (order.userId == null || !earnsOrderCoins({ total: order.total, paymentStatus })) return { coins: 0, skipped: "unpaid" };
  if (cfg.pct <= 0) return { coins: 0, skipped: "off" };
  const note = (text: string) => db.run(sql`INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ${makePublicId("oac")()}, ${Date.now()}, ${order.id}, 'note', ${text} WHERE NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ${order.id} AND type = 'note' AND note = ${text})`);
  if (cfg.rate == null) {
    await note(`No coins earned: no coin value set for ${cfg.currency}`);
    return { coins: 0, skipped: "no_rate" };
  }
  const coins = earnCoins({ total: Number(order.total), taxTotal: order.pricingSnapshot?.taxTotal ?? 0, pct: cfg.pct, valuePerCoin: cfg.rate });
  if (coins <= 0) return { coins: 0, skipped: "off" };
  const res = await creditCoins(db, { userId: order.userId, coins, eventType: "order_activated", sourceType: "order", sourceId: order.id, orderId: order.id, memo: `Earned ${cfg.pct}% on order ${order.deploymentId}`, cap: cfg.cap, requirePaid: cfg.requirePaid, requireLive: order.id });
  if (res === "not_paid") return { coins: 0, skipped: "unpaid" };
  if (res === "cap") {
    await note(`No coins earned: wallet cap reached (${coins} coins skipped)`);
    return { coins: 0, skipped: "cap" };
  }
  return res === "credited" ? { coins } : { coins: 0, skipped: "already" };
}

export { coinsUnderCap };

const unexpiredRowSql = (now: number) => sql`(${s.walletLedger.reservedUntil} is null or ${s.walletLedger.reservedUntil} > ${now})`;

/** Active coin value for `currency` (rates are append-only). Throws when none is set. */
export async function activeRate(db: Db, currency: string): Promise<number> {
  const [row] = await db
    .select({ v: s.coinRate.valuePerCoin })
    .from(s.coinRate)
    .where(eq(s.coinRate.currency, currency))
    .orderBy(desc(s.coinRate.createdAt), sql`${s.coinRate}.rowid desc`)
    .limit(1);
  if (!row) throw new ValidationError(`No coin rate for ${currency}`);
  return Number(row.v);
}

/** Dollar value of `coins` in `currency`, or null when no rate is set. */
export async function moneyValue(db: Db, coins: number, currency: string): Promise<number | null> {
  const [row] = await db
    .select({ v: s.coinRate.valuePerCoin })
    .from(s.coinRate)
    .where(eq(s.coinRate.currency, currency))
    .orderBy(desc(s.coinRate.createdAt), sql`${s.coinRate}.rowid desc`)
    .limit(1);
  return row ? Number((coins * Number(row.v)).toFixed(2)) : null;
}

/** Customer-owned lifetime earned & spent coins (lapsed holds excluded). */
export async function earnSpendTotals(db: Db, userId: string, now = Date.now()): Promise<{ earned: number; spent: number }> {
  const [row] = await db
    .select({
      earned: sql<number>`cast(coalesce(sum(case when ${s.walletLedger.direction} = 'credit' then ${s.walletLedger.coins} else 0 end), 0) as integer)`,
      spent: sql<number>`cast(coalesce(sum(case when ${s.walletLedger.direction} = 'debit' then ${s.walletLedger.coins} else 0 end), 0) as integer)`,
    })
    .from(s.walletLedger)
    .where(and(eq(s.walletLedger.userId, userId), unexpiredRowSql(now)));
  return { earned: row?.earned ?? 0, spent: row?.spent ?? 0 };
}

/** Customer-owned coin ledger page (lapsed holds excluded), newest first. */
export async function ledgerPage(
  db: Db,
  userId: string,
  condition: Condition | undefined,
  page: PageRequest,
  now = Date.now(),
): Promise<Page<WalletTxRow>> {
  const facet = conditionToSql(
    condition,
    columnResolver(
      {
        direction: s.walletLedger.direction,
        sourceType: s.walletLedger.sourceType,
        eventType: s.walletLedger.eventType,
        createdAt: s.walletLedger.createdAt,
      },
      "sqlite",
    ),
  );
  const where = and(eq(s.walletLedger.userId, userId), unexpiredRowSql(now), facet);
  const [items, [{ total }]] = await Promise.all([
    db
      .select({
        publicId: s.walletLedger.id,
        direction: s.walletLedger.direction,
        coins: s.walletLedger.coins,
        eventType: s.walletLedger.eventType,
        sourceType: s.walletLedger.sourceType,
        memo: s.walletLedger.memo,
        orderId: s.walletLedger.orderId,
        createdAt: s.walletLedger.createdAt,
      })
      .from(s.walletLedger)
      .where(where)
      .orderBy(desc(s.walletLedger.createdAt), sql`${s.walletLedger}.rowid desc`)
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(s.walletLedger)
      .where(where),
  ]);
  return { items: items as WalletTxRow[], page: page.page, size: page.size, total };
}

/**
 * Staff manual coin adjustment (positive or negative). Fails closed if the customer is outside `visible`.
 * Cap (for credits) and balance (for debits) are enforced inside the INSERT statement alongside an explicit
 * NOT EXISTS on `(user_id, source_type, source_id)` with `event_type IS NULL` so retries with the same `sourceId`
 * are idempotent per customer (one customer's key can never swallow another's adjustment).
 */
export async function adjustCoins(
  db: Db,
  visible: Visible,
  args: { userId: string; delta: number; memo: string; sourceId?: string },
  actorId: string | null,
  now = Date.now(),
): Promise<{ id: string; balance: number }> {
  await assertCustomerVisible(db, args.userId, visible);
  if (!Number.isInteger(args.delta) || args.delta === 0) throw new ValidationError("Coin adjustment must be a non-zero whole number");
  const memo = args.memo.trim();
  if (!memo) throw new ValidationError("Add a memo for this adjustment");

  const direction = args.delta > 0 ? "credit" : "debit";
  const coins = Math.abs(args.delta);
  const sourceId = args.sourceId ?? `adj:${crypto.randomUUID()}`;
  // The ceiling always comes from the Coin Rate settings (NULL = unlimited there); a caller can never widen it.
  const cap = await getMaxWalletBalance(db);
  const balSub = sql`(SELECT cast(coalesce(sum(CASE WHEN direction = 'credit' THEN coins ELSE -coins END), 0) AS integer) FROM wallet_ledger WHERE user_id = ${args.userId} AND (reserved_until IS NULL OR reserved_until > ${now}))`;

  const inserted = await db.all<{ id: string }>(sql`
    INSERT INTO wallet_ledger (id, created_at, created_by, user_id, direction, event_type, source_type, source_id, coins, memo)
    SELECT ${newId()}, ${now}, ${actorId}, ${args.userId}, ${direction}, NULL, 'adjustment', ${sourceId}, ${coins}, ${memo}
    WHERE NOT EXISTS (SELECT 1 FROM wallet_ledger WHERE user_id = ${args.userId} AND source_type = 'adjustment' AND source_id = ${sourceId} AND event_type IS NULL)
      AND (
        (${direction} = 'credit' AND (${cap} IS NULL OR (${balSub}) + ${coins} <= ${cap}))
        OR (${direction} = 'debit' AND (${balSub}) >= ${coins})
      )
    RETURNING id`);

  if (inserted[0]) return { id: inserted[0].id, balance: await balance(db, args.userId, now) };

  const [dup] = await db.all<{ id: string }>(sql`
    SELECT id FROM wallet_ledger WHERE user_id = ${args.userId} AND source_type = 'adjustment' AND source_id = ${sourceId} AND event_type IS NULL LIMIT 1`);
  if (dup) return { id: dup.id, balance: await balance(db, args.userId, now) };

  if (args.delta < 0) throw new ValidationError("Insufficient coins");
  throw new ValidationError("Wallet cap exceeded");
}

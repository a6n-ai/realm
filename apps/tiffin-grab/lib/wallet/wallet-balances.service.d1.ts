import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { and, desc, eq, gt, gte, lte, ne, or, sql, type SQL } from "drizzle-orm";

type Range = { from: number; to: number };

export type BalanceSortColumn = "customer" | "balance" | "value" | "earned" | "redeemed" | "last";
export type BalanceFilter = "has" | "zero";

const inRange = (r: Range) => and(gte(s.walletLedger.createdAt, r.from), lte(s.walletLedger.createdAt, r.to));
const signedCoinsSql = sql<number>`case when ${s.walletLedger.direction} = 'credit' then ${s.walletLedger.coins} else -${s.walletLedger.coins} end`;
const unexpiredSql = (asOf: number) => sql`(${s.walletLedger.reservedUntil} is null or ${s.walletLedger.reservedUntil} > ${asOf})`;
const earnedCoinsSql = sql<number>`cast(coalesce(sum(case when ${s.walletLedger.direction} = 'credit' then ${s.walletLedger.coins} else 0 end), 0) as integer)`;
const spentCoinsSql = sql<number>`cast(coalesce(sum(case when ${s.walletLedger.direction} = 'debit' then ${s.walletLedger.coins} else 0 end), 0) as integer)`;

/** Spendable coins: live holds count against the balance, lapsed ones do not. */
export const balanceSql = (asOf: number = Date.now()) =>
  sql<number>`cast(coalesce(sum(case when ${s.walletLedger.createdAt} <= ${asOf} and ${unexpiredSql(asOf)} then ${signedCoinsSql} else 0 end), 0) as integer)`;

const customerOnly = and(eq(s.users.role, "user"), ne(s.users.status, "deleted"));

export async function latestCoinRateValue(db: Db): Promise<string | null> {
  const [row] = await db.select({ v: s.coinRate.valuePerCoin }).from(s.coinRate).orderBy(desc(s.coinRate.createdAt), sql`${s.coinRate}.rowid desc`).limit(1);
  return row?.v ?? null;
}

export async function currentRate(db: Db): Promise<number | null> {
  const v = await latestCoinRateValue(db);
  return v == null ? null : Number(v);
}

/** Rates are append-only: the newest row is the rate in force. */
export async function saveCoinRate(
  db: Db,
  currency: string,
  valuePerCoin: number,
  fx: { now?: number; evictCache?: () => Promise<void> } = {},
): Promise<void> {
  const now = fx.now ?? Date.now();
  await db.insert(s.coinRate).values({ currency, valuePerCoin: valuePerCoin.toFixed(4), createdAt: now } as never);
  await fx.evictCache?.();
}

const money = (coins: number, rate: number | null) => (rate == null ? null : Number((coins * rate).toFixed(2)));
const asOfEnd = (range: Range, now: number) => Math.min(range.to, now);

function perUserBalances(db: Db, asOf: number) {
  return db
    .select({
      userId: s.walletLedger.userId,
      balance: balanceSql(asOf).as("balance"),
      last: sql<number>`max(${s.walletLedger.createdAt})`.as("last"),
    })
    .from(s.walletLedger)
    .where(lte(s.walletLedger.createdAt, asOf))
    .groupBy(s.walletLedger.userId)
    .as("bal");
}

/** Cards: balance figures are as of the range end; earned and redeemed are within the range. */
export async function walletBalanceStats(db: Db, visible: Visible, range: Range, now = Date.now()) {
  if (noVisibleOrgs(visible)) {
    const rate = await currentRate(db);
    return { outstanding: 0, value: money(0, rate), walletsWithBalance: 0, earned: 0, redeemed: 0 };
  }
  const bal = perUserBalances(db, asOfEnd(range, now));
  const vis = customerVisible(sql`${s.users.id}`, visible);
  const [[held], [flow], rate] = await Promise.all([
    db
      .select({
        outstanding: sql<number>`cast(coalesce(sum(${bal.balance}), 0) as integer)`,
        wallets: sql<number>`cast(coalesce(sum(case when ${bal.balance} > 0 then 1 else 0 end), 0) as integer)`,
      })
      .from(bal)
      .innerJoin(s.users, eq(s.users.id, bal.userId))
      .where(and(customerOnly, vis)),
    db
      .select({ earned: earnedCoinsSql, redeemed: spentCoinsSql })
      .from(s.walletLedger)
      .innerJoin(s.users, eq(s.users.id, s.walletLedger.userId))
      .where(and(customerOnly, vis, unexpiredSql(now), inRange(range))),
    currentRate(db),
  ]);
  return {
    outstanding: held!.outstanding,
    value: money(held!.outstanding, rate),
    walletsWithBalance: held!.wallets,
    earned: flow!.earned,
    redeemed: flow!.redeemed,
  };
}

export async function listWalletBalances(
  db: Db,
  visible: Visible,
  { q, filter, sort, page, range }: {
    q?: string;
    filter?: BalanceFilter;
    sort: { column: BalanceSortColumn; dir: "asc" | "desc" };
    page: { page: number; size: number };
    range: Range;
  },
  now = Date.now(),
) {
  if (noVisibleOrgs(visible)) return { rows: [], total: 0 };
  const bal = perUserBalances(db, asOfEnd(range, now));
  const flow = db
    .select({
      userId: s.walletLedger.userId,
      earned: earnedCoinsSql.as("earned"),
      redeemed: spentCoinsSql.as("redeemed"),
    })
    .from(s.walletLedger)
    .where(and(unexpiredSql(now), inRange(range)))
    .groupBy(s.walletLedger.userId)
    .as("flow");

  const earned = sql<number>`cast(coalesce(${flow.earned}, 0) as integer)`;
  const redeemed = sql<number>`cast(coalesce(${flow.redeemed}, 0) as integer)`;
  const pattern = q ? `%${q}%` : undefined;
  const search: SQL | undefined = pattern
    ? or(
        sql`lower(${s.users.name}) like lower(${pattern})`,
        sql`lower(${s.users.email}) like lower(${pattern})`,
        sql`lower(${s.users.phone}) like lower(${pattern})`,
      )
    : undefined;
  const where = and(
    customerOnly,
    customerVisible(sql`${s.users.id}`, visible),
    search,
    filter === "has" ? gt(bal.balance, 0) : undefined,
    filter === "zero" ? sql`${bal.balance} <= 0` : undefined,
  );
  const col = {
    customer: sql`lower(coalesce(${s.users.name}, ${s.users.email}))`,
    balance: bal.balance,
    value: bal.balance,
    earned,
    redeemed,
    last: bal.last,
  }[sort.column];

  const [rows, [{ n }], rate] = await Promise.all([
    db
      .select({
        userId: s.users.id,
        publicId: s.users.id,
        name: s.users.name,
        email: s.users.email,
        phone: s.users.phone,
        balance: bal.balance,
        earned,
        redeemed,
        last: bal.last,
      })
      .from(bal)
      .innerJoin(s.users, eq(s.users.id, bal.userId))
      .leftJoin(flow, eq(flow.userId, bal.userId))
      .where(where)
      .orderBy(...pageOrderD1(sort.dir, col, s.users.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db
      .select({ n: sql<number>`cast(count(*) as integer)` })
      .from(bal)
      .innerJoin(s.users, eq(s.users.id, bal.userId))
      .leftJoin(flow, eq(flow.userId, bal.userId))
      .where(where),
    currentRate(db),
  ]);
  return { rows: rows.map((r) => ({ ...r, value: money(r.balance, rate) })), total: n };
}

export async function customerWalletStats(db: Db, userId: string, visible: Visible, now = Date.now()) {
  if (noVisibleOrgs(visible)) {
    const rate = await currentRate(db);
    return { balance: 0, earned: 0, redeemed: 0, last: null, rate, value: money(0, rate) };
  }
  const [[agg], rate] = await Promise.all([
    db
      .select({
        balance: balanceSql(now),
        earned: earnedCoinsSql,
        redeemed: spentCoinsSql,
        last: sql<number | null>`max(${s.walletLedger.createdAt})`,
      })
      .from(s.walletLedger)
      .where(and(eq(s.walletLedger.userId, userId), unexpiredSql(now), customerVisible(sql`${s.walletLedger.userId}`, visible))),
    currentRate(db),
  ]);
  return { ...agg!, rate, value: money(agg!.balance, rate) };
}

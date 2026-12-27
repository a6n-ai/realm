import { eachDate } from "@foundry/commons/util/dates";
import { sql, type SQL } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { orderFilter, type Scope } from "./scope";

/** Fils to AED, to two places. */
export const aed = (fils: number) => Math.round(fils) / 100;

/** The Dubai day of an epoch-ms column. */
export const dubaiDay = (ms: SQL) => sql`date(${ms} / 1000 + 14400, 'unixepoch')`;

/** A VAT-inclusive amount without its VAT; `vatBps` is the order's own rate. */
export const exVat = (fils: SQL, vatBps: SQL) => sql`(${fils}) * 10000.0 / (10000 + ${vatBps})`;

/**
 * Every paid payment in range, one row each: the only definition of money received that analytics has.
 * `net` is revenue (less refunds, ex VAT). A refund has no date of its own, so it counts on the payment's day.
 * Columns: id, method, amount, refunded, net, day, order_id, customer_id, owner_id, plan_key, tier.
 */
export function paidRows(org: string, scope: Scope): SQL {
  const method = scope.method ? sql` AND p.method = ${scope.method}` : sql``;
  return sql`SELECT p.id, p.method, p.amount, p.refunded, ${exVat(sql`p.amount - p.refunded`, sql`o.vat_bps`)} AS net,
      ${dubaiDay(sql`p.paid_at`)} AS day, o.id AS order_id, o.customer_id, o.owner_id, o.plan_key, o.tier
    FROM payments p JOIN orders o ON o.id = p.order_id AND o.organization_id = p.organization_id
    WHERE p.organization_id = ${org} AND p.status = 'paid' AND p.paid_at >= ${scope.fromMs} AND p.paid_at <= ${scope.toMs}${method}${orderFilter(scope)}`;
}

export type MoneyDay = { day: string; net: number; gross: number; tax: number; refunds: number };

/** Money per day in AED, every day of the range present. */
export async function revenueByDay(db: CrmDb, org: string, scope: Scope): Promise<MoneyDay[]> {
  const rows = await db.all<MoneyDay>(sql`SELECT day, sum(net) AS net, sum(amount) AS gross,
      sum(amount - refunded - net) AS tax, sum(refunded) AS refunds
    FROM (${paidRows(org, scope)}) GROUP BY day`);
  const by = new Map(rows.map((r) => [r.day, r]));
  return [...eachDate(scope.from, scope.to)].map((day) => {
    const r = by.get(day);
    return { day, net: aed(r?.net ?? 0), gross: aed(r?.gross ?? 0), tax: aed(r?.tax ?? 0), refunds: aed(r?.refunds ?? 0) };
  });
}

import { and, eq, gte, inArray, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { zonedDateIso } from "@foundry/commons";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { round2 } from "@foundry/commons/util/money";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { CAPTURED, PAID } from "@/lib/payments/status";
import { dateWhere, intCount, noOrgs, ordersScope } from "./scope.d1";

/** The date money moved: capture, else row creation (same fallback the payments list uses). */
export const moneyDate = sql`coalesce(${s.payments.capturedAt}, ${s.payments.createdAt})`;

const capturedSql = sql.join(CAPTURED.map((st) => sql`${st}`), sql`, `);
const wpMigratedSql = sql`(json_type(${s.orders.pricingSnapshot}, '$.wordpress') is not null and not exists (
  select 1 from ${s.payments} wp_p where wp_p.order_id = ${s.orders.id}
  and wp_p.status in (${capturedSql}) and wp_p.addon_request is null
))`;

// pricingSnapshot and addonRequest are JSON columns (stored in dollars), while payments.amount, payments.surchargeAmount,
// and ledgerEntries.amount are c.decimal(..., 2) (stored as integer cents). taxShare and refundExSurcharge are dimensionless ratios.
const appliedAddon = (key: "taxTotal" | "amountDue") =>
  sql`coalesce(cast(json_extract(${s.orders.pricingSnapshot}, ${sql.raw(`'$.appliedAddons.${key}'`)}) as real), 0.0)`;
const quoteTax = sql`(case when ${s.payments.addonRequest} is not null then cast(json_extract(${s.payments.addonRequest}, '$.taxTotal') as real) else cast(json_extract(${s.orders.pricingSnapshot}, '$.taxTotal') as real) - ${appliedAddon("taxTotal")} end)`;
const quoteTotal = sql`(case when ${s.payments.addonRequest} is not null then cast(json_extract(${s.payments.addonRequest}, '$.amountDue') as real) else cast(json_extract(${s.orders.pricingSnapshot}, '$.total') as real) - ${appliedAddon("amountDue")} end)`;
/** Share of a payment that is tax. Missing tax is tax-free; a zero or missing quote total yields null (contributes 0). */
const taxShare = sql`(coalesce(${quoteTax}, 0.0) / nullif(${quoteTotal}, 0.0))`;

/** Payment amount without tax (in cents). `amount` already excludes the card surcharge, which is stored separately. */
export function netExTax(): SQL {
  return sql`coalesce(${s.payments.amount} * (1.0 - ${taxShare}), 0.0)`;
}

const refundExSurcharge = sql`coalesce(${s.ledgerEntries.amount} * (cast(${s.payments.amount} as real) / nullif(${s.payments.amount} + ${s.payments.surchargeAmount}, 0)), 0.0)`;
export const refundExTax = sql`coalesce(${refundExSurcharge} * (1.0 - ${taxShare}), 0.0)`;

const sqlList = (v: readonly string[]) => sql.join(v.map((x) => sql`${x}`), sql`, `);
export const methodWhere = (scope: AnalyticsScope) =>
  scope.extra.method?.length ? sql`${s.payments.method} in (${sqlList(scope.extra.method)})` : undefined;

function moneyRows(scope: AnalyticsScope, payKey: SQL, refKey: SQL): SQL {
  return sql`
    select ${payKey} as key, ${s.payments.amount} as gross, ${netExTax()} as net, ${s.payments.surchargeAmount} as surcharge,
      0.0 as refunds, 0.0 as refund_ex_sur, 0.0 as refund_ex, 1 as pay_cnt,
      (case when ${inArray(s.payments.status, [...PAID])} then 1 else 0 end) as settled_cnt,
      (case when ${s.payments.status} = 'refunded' and not exists (select 1 from ${s.ledgerEntries} le where le.payment_id = ${s.payments.id} and le.type = 'refund') then 1 else 0 end) as legacy
    from ${s.payments} inner join ${s.orders} on ${s.orders.id} = ${s.payments.orderId}
    where ${and(ordersScope(scope), methodWhere(scope), inArray(s.payments.status, [...CAPTURED]), dateWhere(moneyDate, scope)) ?? sql`1 = 1`}
    union all
    select ${refKey}, 0.0, 0.0, 0.0, ${s.ledgerEntries.amount}, ${refundExSurcharge}, ${refundExTax}, 0, 0, 0
    from ${s.ledgerEntries} inner join ${s.payments} on ${s.payments.id} = ${s.ledgerEntries.paymentId} inner join ${s.orders} on ${s.orders.id} = ${s.payments.orderId}
    where ${and(ordersScope(scope), methodWhere(scope), eq(s.ledgerEntries.type, "refund"), dateWhere(s.ledgerEntries.createdAt, scope)) ?? sql`1 = 1`}`;
}

const ZERO: RevenueTotals = {
  gross: 0,
  tax: 0,
  net: 0,
  refunds: 0,
  refundsExTax: 0,
  refundsExSurcharge: 0,
  surcharge: 0,
  payments: 0,
  unlinkedRefunds: 0,
  refundedWithoutLedger: 0,
};

export async function revenueTotals(db: Db, scope: AnalyticsScope): Promise<RevenueTotals> {
  if (noOrgs(scope)) return ZERO;
  const key = sql`'all'`;
  const inScopeOrder = db.select({ id: s.orders.id }).from(s.orders).where(ordersScope(scope));
  const [[t], [unlinked]] = await Promise.all([
    db.all<{
      gross: number;
      net: number;
      refunds: number;
      refund_ex: number;
      refund_ex_sur: number;
      surcharge: number;
      payments: number;
      legacy: number;
    }>(sql`
      with u as (${moneyRows(scope, key, key)})
      select coalesce(sum(gross), 0) as gross,
        coalesce(sum(net), 0) as net,
        coalesce(sum(refunds), 0) as refunds,
        coalesce(sum(refund_ex), 0) as refund_ex,
        coalesce(sum(refund_ex_sur), 0) as refund_ex_sur,
        coalesce(sum(surcharge), 0) as surcharge,
        cast(coalesce(sum(pay_cnt), 0) as integer) as payments,
        cast(coalesce(sum(legacy), 0) as integer) as legacy
      from u`),
    db
      .select({ n: intCount })
      .from(s.ledgerEntries)
      .where(
        and(
          eq(s.ledgerEntries.type, "refund"),
          isNull(s.ledgerEntries.paymentId),
          dateWhere(s.ledgerEntries.createdAt, scope),
          scope.orgIds === "all"
            ? or(inArray(s.ledgerEntries.orderId, inScopeOrder), isNull(s.ledgerEntries.orderId))
            : inArray(s.ledgerEntries.orderId, inScopeOrder),
        ),
      ),
  ]);
  const grossCents = Number(t?.gross ?? 0);
  const netCents = Number(t?.net ?? 0);
  const refundExCents = Number(t?.refund_ex ?? 0);
  const refundExSurCents = Number(t?.refund_ex_sur ?? 0);
  const refundsCents = Number(t?.refunds ?? 0);
  const surchargeCents = Number(t?.surcharge ?? 0);
  return {
    gross: round2(grossCents / 100),
    tax: round2((grossCents - refundExSurCents - (netCents - refundExCents)) / 100),
    net: round2((netCents - refundExCents) / 100),
    refunds: round2(refundsCents / 100),
    refundsExTax: round2(refundExCents / 100),
    refundsExSurcharge: round2(refundExSurCents / 100),
    surcharge: round2(surchargeCents / 100),
    payments: Number(t?.payments ?? 0),
    unlinkedRefunds: Number(unlinked?.n ?? 0),
    refundedWithoutLedger: Number(t?.legacy ?? 0),
  };
}

const cohortSql = sql`(case when ${s.orders.trialLength} is not null then 'trial' when exists (select 1 from ${s.orders} as prev_order where prev_order.user_id = ${s.orders.userId} and prev_order.id <> ${s.orders.id} and prev_order.trial_length is null and prev_order.status in ('pending', 'waitlisted', 'active', 'paused', 'completed') and (prev_order.created_at < ${s.orders.createdAt} or (prev_order.created_at = ${s.orders.createdAt} and prev_order.id < ${s.orders.id}))) then 'renewal' else 'new' end)`;

function bucketKey(dim: Exclude<RevenueDim, "day">): SQL {
  switch (dim) {
    case "method":
      return sql`${s.payments.method}`;
    case "plan":
      return sql`(select p2.key from ${s.plans} as p2 where p2.id = ${s.orders.planId})`;
    case "mealSize":
      return sql`(select m2.key from ${s.mealSizes} as m2 where m2.id = ${s.orders.mealSizeId})`;
    case "mealSizeWeeks":
      return sql`(select m2.key || '|' || cast(${s.orders.durationWeeks} as text) from ${s.mealSizes} as m2 where m2.id = ${s.orders.mealSizeId})`;
    case "cohort":
      return cohortSql;
    case "owner":
      return sql`${s.orders.currentOwner}`;
  }
}

/** Per-bucket totals. Refunds land in the refund's own day (dim "day") or its order's bucket (other dims). */
export async function revenueBy(db: Db, scope: AnalyticsScope, dim: RevenueDim): Promise<RevenueBucket[]> {
  if (noOrgs(scope)) return [];
  if (dim === "day") {
    const rows = await db.all<{
      ts: number;
      gross: number;
      net: number;
      refund_ex: number;
      refund_ex_sur: number;
      pay_cnt: number;
      settled_cnt: number;
    }>(sql`
      with u as (${moneyRows(scope, moneyDate, sql`${s.ledgerEntries.createdAt}`)})
      select key as ts, gross, net, refund_ex, refund_ex_sur, pay_cnt, settled_cnt from u`);
    const byDay = new Map<
      string,
      { gross: number; net: number; refundEx: number; refundExSur: number; payments: number; settledPayments: number }
    >();
    for (const r of rows) {
      const day = zonedDateIso(Number(r.ts), scope.tz);
      const b = byDay.get(day) ?? { gross: 0, net: 0, refundEx: 0, refundExSur: 0, payments: 0, settledPayments: 0 };
      b.gross += Number(r.gross);
      b.net += Number(r.net);
      b.refundEx += Number(r.refund_ex);
      b.refundExSur += Number(r.refund_ex_sur);
      b.payments += Number(r.pay_cnt);
      b.settledPayments += Number(r.settled_cnt);
      byDay.set(day, b);
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, b]) => ({
        key,
        gross: round2(b.gross / 100),
        net: round2((b.net - b.refundEx) / 100),
        refundsExTax: round2(b.refundEx / 100),
        refundsExSurcharge: round2(b.refundExSur / 100),
        payments: b.payments,
        settledPayments: b.settledPayments,
      }));
  }

  const keyExpr = bucketKey(dim);
  const rows = await db.all<{
    key: string;
    gross: number;
    net: number;
    refund_ex: number;
    refund_ex_sur: number;
    payments: number;
    settled_payments: number;
  }>(sql`
    with u as (${moneyRows(scope, keyExpr, keyExpr)})
    select coalesce(key, 'unknown') as key,
      coalesce(sum(gross), 0) as gross,
      coalesce(sum(net) - sum(refund_ex), 0) as net,
      coalesce(sum(refund_ex), 0) as refund_ex,
      coalesce(sum(refund_ex_sur), 0) as refund_ex_sur,
      cast(coalesce(sum(pay_cnt), 0) as integer) as payments,
      cast(coalesce(sum(settled_cnt), 0) as integer) as settled_payments
    from u group by key order by key`);
  return rows.map((r) => ({
    key: String(r.key),
    gross: round2(Number(r.gross) / 100),
    net: round2(Number(r.net) / 100),
    refundsExTax: round2(Number(r.refund_ex) / 100),
    refundsExSurcharge: round2(Number(r.refund_ex_sur) / 100),
    payments: Number(r.payments),
    settledPayments: Number(r.settled_payments),
  }));
}

/** Every payment status in the window, dated like revenueTotals (capture date, else creation). */
export async function paymentsByStatus(db: Db, scope: AnalyticsScope): Promise<PaymentStatusRow[]> {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({
      status: s.payments.status,
      count: intCount,
      amountCents: sql<number>`cast(coalesce(sum(${s.payments.amount}), 0) as integer)`,
    })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(and(ordersScope(scope), methodWhere(scope), dateWhere(moneyDate, scope)))
    .groupBy(s.payments.status);
  return rows.map((r) => ({
    status: String(r.status),
    count: Number(r.count),
    amount: round2(Number(r.amountCents) / 100),
  }));
}

// pricingSnapshot is JSON (values already in dollars), so FREE_PRICE is in dollars.
const snapNum = (key: string) => sql`coalesce(cast(json_extract(${s.orders.pricingSnapshot}, ${sql.raw(`'$.${key}'`)}) as real), 0.0)`;
const FREE_PRICE = sql`((${snapNum("total")} - ${snapNum("taxTotal")} - ${appliedAddon("amountDue")} + ${appliedAddon("taxTotal")}) / nullif(${snapNum("tiffinCount")}, 0.0))`;
const FREE_VALUED = sql`(${snapNum("total")} > 0 and ${snapNum("tiffinCount")} > 0 and not ${wpMigratedSql})`;

/**
 * Scheduled complimentary units up to today, by delivery date, at the order's per-tiffin price. No payment exists, so
 * shown beside revenue, never inside it.
 */
export async function freeTiffins(db: Db, scope: AnalyticsScope, now = Date.now()): Promise<FreeTiffins> {
  if (noOrgs(scope)) return { count: 0, orders: 0, valued: 0, notValued: 0, amount: 0, byReason: [] };
  const from = isoDateInZone(scope.fromMs, scope.tz);
  const to = [isoDateInZone(scope.toMs, scope.tz), isoDateInZone(now, scope.tz)].sort()[0]!;
  const reason = sql<string | null>`trim(${s.deliveries.complimentaryNote})`;
  const rows = await db
    .select({
      reason,
      orderId: s.orders.id,
      count: sql<number>`cast(coalesce(sum(${s.deliveries.tiffinUnits}), 0) as integer)`,
      valued: sql<number>`cast(coalesce(sum(case when ${FREE_VALUED} then ${s.deliveries.tiffinUnits} else 0 end), 0) as integer)`,
      amount: sql<number>`coalesce(sum(case when ${FREE_VALUED} then cast(${s.deliveries.tiffinUnits} as real) * ${FREE_PRICE} else 0.0 end), 0.0)`,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(
      and(
        isNotNull(s.deliveries.complimentaryNote),
        eq(s.deliveries.status, "scheduled"),
        gte(s.deliveries.deliveryDate, from),
        lte(s.deliveries.deliveryDate, to),
        ordersScope(scope),
      ),
    )
    .groupBy(reason, s.orders.id);

  const count = rows.reduce((acc, r) => acc + Number(r.count), 0);
  const valued = rows.reduce((acc, r) => acc + Number(r.valued), 0);
  const orderIds = new Set(rows.map((r) => r.orderId));
  const merged = new Map<string, { count: number; amount: number }>();
  for (const r of rows) {
    const key = r.reason || "No reason given";
    const m = merged.get(key) ?? { count: 0, amount: 0 };
    m.count += Number(r.count);
    m.amount += Number(r.amount);
    merged.set(key, m);
  }
  const byReason = [...merged]
    .map(([label, m]) => ({ reason: label, count: m.count, amount: round2(m.amount) }))
    .sort((a, b) => b.count - a.count || b.amount - a.amount || a.reason.localeCompare(b.reason));
  return {
    count,
    orders: orderIds.size,
    valued,
    notValued: count - valued,
    amount: round2(rows.reduce((acc, r) => acc + Number(r.amount), 0)),
    byReason,
  };
}

export type RevenueTotals = {
  gross: number;
  tax: number;
  net: number;
  refunds: number;
  refundsExTax: number;
  /** Refunds on the paid basis (surcharge removed, tax kept): gross minus this is net collected. */
  refundsExSurcharge: number;
  surcharge: number;
  payments: number;
  /** Refund ledger rows in the window that cannot be tied to a payment, scoped through their order when they have one. */
  unlinkedRefunds: number;
  /** Refunded payments with no ledger refund row (refunded before the ledger wrote them): counted as revenue, not deducted. */
  refundedWithoutLedger: number;
};

export type RevenueDim = "day" | "method" | "plan" | "mealSize" | "mealSizeWeeks" | "cohort" | "owner";

export type RevenueBucket = { key: string; gross: number; net: number; refundsExTax: number; refundsExSurcharge: number; payments: number; settledPayments: number };

export type PaymentStatusRow = { status: string; count: number; amount: number };

export type FreeTiffins = { count: number; orders: number; valued: number; notValued: number; amount: number; byReason: FreeTiffinReason[] };

export type FreeTiffinReason = { reason: string; count: number; amount: number };

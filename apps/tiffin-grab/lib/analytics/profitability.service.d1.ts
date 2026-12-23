import { eachDate, isoDateInZone } from "@foundry/commons/util/dates";
import { round2 } from "@foundry/commons/util/money";
import { and, eq, gt, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chartPeriod } from "@/lib/analytics/buckets";
import {
  costBreakdown,
  decorateDay,
  freeTiffinCost,
  kpis,
  rollup,
  type CostPart,
  type FreeTiffinCost,
  type Grain,
  type ProfitabilityAssumptions,
  type ProfitabilityKpis,
  type ProfitRow,
} from "@/lib/analytics/profitability";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { CAPTURED } from "@/lib/payments/status";
import { deliveredBase, deliveredWhere } from "./delivered-where.d1";
import { foodCostByDate } from "./food-cost.service.d1";
import { moneyDate, netExTax, refundExTax, revenueBy, revenueTotals } from "./metrics/money.d1";
import { dateWhere, intCount, noOrgs, ordersScope } from "./metrics/scope.d1";
import { getProfitabilityAssumptions } from "./profitability-settings.d1";

export type { Grain, ProfitabilityAssumptions, ProfitabilityKpis, ProfitRow };

export type ProfitabilityReport = {
  grain: Grain;
  month: string;
  from: string;
  to: string;
  assumptions: ProfitabilityAssumptions;
  kpis: ProfitabilityKpis;
  rows: ProfitRow[];
  costParts: CostPart[];
  /** Free (complimentary) tiffins delivered: no revenue, and this share of food, driver and other cost. */
  free: FreeTiffinCost;
  /** Delivered tiffins on WP-migrated orders (no stored price, no payment here): left out of revenue and per-tiffin costs. */
  migratedTiffinsExcluded: number;
  /** Captured add-on payments on migrated orders in range: their money is not in earned revenue either. */
  migratedAddonPayments: number;
  trend: { period: string; profit: number; revenue: number }[];
  nextCutoffAt: number | null;
  /** Delivered tiffins with an item or category that has no cost rate: their food cost is missing, not zero. */
  tiffinsWithoutRate: number;
  unratedCategories: string[];
};

const capturedSql = sql.join(CAPTURED.map((st) => sql`${st}`), sql`, `);
const wpMigratedSql = sql`(json_type(${s.orders.pricingSnapshot}, '$.wordpress') is not null and not exists (
  select 1 from ${s.payments} wp_p where wp_p.order_id = ${s.orders.id}
  and wp_p.status in (${capturedSql}) and wp_p.addon_request is null
))`;

export const HAS_CAPTURED = sql`exists (
  select 1 from ${s.payments} where ${s.payments.orderId} = ${s.orders.id}
  and ${inArray(s.payments.status, [...CAPTURED])}
)`;

// netExTax(), refundExTax, coupon_redemptions.amount_applied, and orders.total are in integer cents (scale 2);
// pricing_snapshot JSON fields are in dollars, so multiply JSON values by 100.0 here and divide by 100.0 at the per-tiffin edge.
const CAPTURED_NET_CENTS = sql`(select coalesce(sum(${netExTax()}), 0.0) from ${s.payments}
    where ${s.payments.orderId} = ${s.orders.id} and ${inArray(s.payments.status, [...CAPTURED])})`;
const ORDER_EARNED_CENTS = sql`(${CAPTURED_NET_CENTS}
  - (select coalesce(sum(${refundExTax}), 0.0) from ${s.ledgerEntries}
    inner join ${s.payments} on ${s.payments.id} = ${s.ledgerEntries.paymentId}
    where ${s.payments.orderId} = ${s.orders.id} and ${s.ledgerEntries.type} = 'refund'))`;
export const EARNED_PER_TIFFIN = sql`((${ORDER_EARNED_CENTS} / 100.0) / nullif(${s.orders.tiffinCount}, 0))`;

const COUPON_TOTAL_CENTS = sql`(select coalesce(sum(${s.couponRedemptions.amountApplied}), 0.0) from ${s.couponRedemptions}
    where ${s.couponRedemptions.orderId} = ${s.orders.id})`;
const SNAPSHOT_TAX_CENTS = sql`(coalesce(cast(json_extract(${s.orders.pricingSnapshot}, '$.taxTotal') as real), 0.0) * 100.0)`;
const ORDER_NET_CENTS = sql`(cast(${s.orders.total} as real) - ${SNAPSHOT_TAX_CENTS})`;
const SNAPSHOT_SUBTOTAL_CENTS = sql`(cast(json_extract(${s.orders.pricingSnapshot}, '$.subtotal') as real) * 100.0)`;
const ORDER_LIST_CENTS = sql`coalesce(${SNAPSHOT_SUBTOTAL_CENTS}, ${ORDER_NET_CENTS} + ${COUPON_TOTAL_CENTS})`;
const PLAN_DISCOUNT_DIFF_CENTS = sql`(${ORDER_LIST_CENTS} - ${ORDER_NET_CENTS} - ${COUPON_TOTAL_CENTS})`;
const PLAN_DISCOUNT_CENTS = sql`(case when ${PLAN_DISCOUNT_DIFF_CENTS} > 0.0 then ${PLAN_DISCOUNT_DIFF_CENTS} else 0.0 end)`;
const UNPAID_DIFF_CENTS = sql`(${ORDER_NET_CENTS} - ${CAPTURED_NET_CENTS})`;
const UNPAID_CENTS = sql`(case when ${UNPAID_DIFF_CENTS} > 0.0 then ${UNPAID_DIFF_CENTS} else 0.0 end)`;

const COUPONS_PER_TIFFIN = sql`((${COUPON_TOTAL_CENTS} / 100.0) / nullif(${s.orders.tiffinCount}, 0))`;
export const LIST_PER_TIFFIN = sql`((${ORDER_LIST_CENTS} / 100.0) / nullif(${s.orders.tiffinCount}, 0))`;
export const NET_PER_TIFFIN = sql`((${ORDER_NET_CENTS} / 100.0) / nullif(${s.orders.tiffinCount}, 0))`;
const PLAN_DISCOUNT_PER_TIFFIN = sql`((${PLAN_DISCOUNT_CENTS} / 100.0) / nullif(${s.orders.tiffinCount}, 0))`;
const UNPAID_PER_TIFFIN = sql`((${UNPAID_CENTS} / 100.0) / nullif(${s.orders.tiffinCount}, 0))`;

/**
 * Delivered = scheduled and confirmed. Revenue is what was paid ex tax less refunds, spread over tiffinCount and dated by
 * delivery, never payment; the unpaid remainder is `unpaidRevenue`, and food and driver cost always count.
 */
export async function getProfitabilityReport(
  db: Db,
  opts: {
    month: string;
    grain: Grain;
    now?: number;
    scope: AnalyticsScope;
  },
): Promise<ProfitabilityReport> {
  const now = opts.now ?? Date.now();
  const { grain, month, scope } = opts;
  const assumptions = await getProfitabilityAssumptions(db);
  const timezone = scope.tz;
  const bounds = { from: isoDateInZone(scope.fromMs, timezone), to: isoDateInZone(scope.toMs, timezone) };
  const { from, to } = bounds.from <= bounds.to ? bounds : { from: bounds.to, to: bounds.from };
  const orderWhere = ordersScope(scope);
  const delivered = deliveredBase(scope, from, to);

  const hasNoOrgs = noOrgs(scope);
  const [earnedRows, cashDays, totals, [nextCutoff], [migrated], [migratedAddons], foodByDate] = await Promise.all([
    hasNoOrgs
      ? Promise.resolve([])
      : db
          .select({
            date: s.deliveries.deliveryDate,
            tiffins: sql<number>`cast(coalesce(sum(${s.deliveries.tiffinUnits}), 0) as integer)`,
            revenue: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${s.deliveries.complimentaryNote} is null
              then cast(${s.deliveries.tiffinUnits} as real) * ${EARNED_PER_TIFFIN} end), 0.0)`,
            coupons: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${s.deliveries.complimentaryNote} is null
              then cast(${s.deliveries.tiffinUnits} as real) * ${COUPONS_PER_TIFFIN} end), 0.0)`,
            listValue: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${s.deliveries.complimentaryNote} is null
              then cast(${s.deliveries.tiffinUnits} as real) * ${LIST_PER_TIFFIN} end), 0.0)`,
            planDiscounts: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${s.deliveries.complimentaryNote} is null
              then cast(${s.deliveries.tiffinUnits} as real) * ${PLAN_DISCOUNT_PER_TIFFIN} end), 0.0)`,
            unpaidRevenue: sql<number>`round(coalesce(sum(case when ${s.deliveries.complimentaryNote} is null
              then cast(${s.deliveries.tiffinUnits} as real) * ${UNPAID_PER_TIFFIN} end), 0.0), 2)`,
          })
          .from(s.deliveries)
          .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
          .where(deliveredWhere(scope, from, to))
          .groupBy(s.deliveries.deliveryDate),
    revenueBy(db, scope, "day"),
    revenueTotals(db, scope),
    hasNoOrgs
      ? Promise.resolve([{ at: null as number | null }])
      : db
          .select({ at: sql<number | null>`min(${s.deliveries.cutoffAt})` })
          .from(s.deliveries)
          .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
          .where(
            and(
              eq(s.deliveries.status, "scheduled"),
              gt(s.deliveries.cutoffAt, now),
              sql`(${s.deliveries.optimoCompletionStatus} is null or ${s.deliveries.optimoCompletionStatus} <> 'success')`,
              gte(s.deliveries.deliveryDate, from),
              lte(s.deliveries.deliveryDate, to),
              orderWhere,
            ),
          ),
    hasNoOrgs
      ? Promise.resolve([{ n: 0 }])
      : db
          .select({ n: sql<number>`cast(coalesce(sum(${s.deliveries.tiffinUnits}), 0) as integer)` })
          .from(s.deliveries)
          .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
          .where(and(...delivered, wpMigratedSql)),
    hasNoOrgs
      ? Promise.resolve([{ n: 0 }])
      : db
          .select({ n: intCount })
          .from(s.payments)
          .innerJoin(s.orders, eq(s.payments.orderId, s.orders.id))
          .where(
            and(
              orderWhere,
              wpMigratedSql,
              inArray(s.payments.status, [...CAPTURED]),
              isNotNull(s.payments.addonRequest),
              dateWhere(moneyDate, scope),
            ),
          ),
    foodCostByDate(db, scope, from, to, now),
  ]);

  const earnedByDate = new Map(earnedRows.map((r) => [String(r.date).slice(0, 10), r]));
  const cashByDate = new Map(cashDays.map((d) => [d.key, d.gross - d.refundsExSurcharge]));

  const today = isoDateInZone(now, timezone);
  const daily = eachDate(from, to < today ? to : today).map((date) =>
    decorateDay(
      {
        date,
        tiffins: Number(earnedByDate.get(date)?.tiffins ?? 0),
        revenue: Number(earnedByDate.get(date)?.revenue ?? 0),
        unpaidRevenue: Number(earnedByDate.get(date)?.unpaidRevenue ?? 0),
        coupons: Number(earnedByDate.get(date)?.coupons ?? 0),
        listValue: Number(earnedByDate.get(date)?.listValue ?? 0),
        planDiscounts: Number(earnedByDate.get(date)?.planDiscounts ?? 0),
        cashCollected: Number(cashByDate.get(date) ?? 0),
        foodCost: foodByDate.get(date)?.foodCost ?? 0,
      },
      assumptions,
    ),
  );

  const rows = rollup(daily, grain);
  const stats = { ...kpis(rows), cashCollected: round2(totals.gross - totals.refundsExSurcharge) };
  const foodDays = [...foodByDate.values()];
  return {
    grain,
    month,
    from,
    to,
    assumptions,
    kpis: stats,
    rows,
    costParts: costBreakdown(rows),
    free: freeTiffinCost(foodDays, assumptions),
    migratedTiffinsExcluded: Number(migrated?.n ?? 0),
    migratedAddonPayments: Number(migratedAddons?.n ?? 0),
    trend: rows.map((r) => ({
      ...chartPeriod(r.date, grain),
      profit: r.profit,
      revenue: r.revenue,
    })),
    nextCutoffAt: nextCutoff?.at == null ? null : Number(nextCutoff.at),
    tiffinsWithoutRate: round2(foodDays.reduce((acc, d) => acc + d.tiffinsWithoutRate, 0)),
    unratedCategories: [...new Set(foodDays.flatMap((d) => d.unratedCategories))].sort(),
  };
}

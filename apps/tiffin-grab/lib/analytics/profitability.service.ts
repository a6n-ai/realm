import { round2 } from "@foundry/commons/util/money";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { couponRedemptions, deliveries, ledgerEntries, orders, payments } from "@/db/schema";
import { getProfitabilityAssumptions } from "@/lib/analytics/profitability-settings";
import { costBreakdown, decorateDay, freeTiffinCost, type FreeTiffinCost, kpis, rollup, type CostPart, type Grain, type ProfitabilityAssumptions, type ProfitabilityKpis, type ProfitRow } from "@/lib/analytics/profitability";
import { chartPeriod } from "@/lib/analytics/buckets";
import { foodCostByDate } from "./food-cost.service";
import { deliveredBase, deliveredWhere } from "./delivered-where";
import { moneyDate, netExTax, refundExTax, revenueBy, revenueTotals } from "./metrics/money";
import { WP_MIGRATED } from "@/lib/orders/wordpress-import-sql";
import { CAPTURED } from "@/lib/payments/status";
import { dateWhere, noOrgs, ordersScope } from "./metrics/scope";
import { type AnalyticsScope } from "@/lib/analytics/scope-types";
import { eachDate, isoDateInZone, utcIso } from "@foundry/commons/util/dates";

function isoDate(v: unknown): string {
  if (v instanceof Date) return utcIso(v);
  return String(v).slice(0, 10);
}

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
  /** Next delivery cutoff in range; when it passes, those tiffins count as delivered. */
  nextCutoffAt: number | null;
  /** Delivered tiffins with an item or category that has no cost rate: their food cost is missing, not zero. */
  tiffinsWithoutRate: number;
  unratedCategories: string[];
};

export const HAS_CAPTURED = sql`exists (
  select 1 from ${payments} where ${payments.orderId} = ${orders.id}
  and ${inArray(payments.status, CAPTURED)}
)`;
// What the order actually earned: its captured payments ex tax, minus ledger refunds ex tax (the
// same expressions the Revenue tab sums). Not date-limited: it is spread over the order's tiffins.
const CAPTURED_NET = sql`(select coalesce(sum(${netExTax()}), 0) from ${payments}
    where ${payments.orderId} = ${orders.id} and ${inArray(payments.status, CAPTURED)})`;
const ORDER_EARNED = sql`(${CAPTURED_NET}
  - (select coalesce(sum(${refundExTax}), 0) from ${ledgerEntries}
    inner join ${payments} on ${payments.id} = ${ledgerEntries.paymentId}
    where ${payments.orderId} = ${orders.id} and ${ledgerEntries.type} = 'refund'))`;
export const EARNED_PER_TIFFIN = sql`(${ORDER_EARNED} / nullif(${orders.tiffinCount}, 0))`;
// Discounts per tiffin, spread like EARNED_PER_TIFFIN so a day's discounts match its revenue.
const COUPON_TOTAL = sql`(select coalesce(sum(${couponRedemptions.amountApplied}), 0) from ${couponRedemptions}
    where ${couponRedemptions.orderId} = ${orders.id})`;
const ORDER_NET = sql`(${orders.total}::numeric - coalesce((${orders.pricingSnapshot}->>'taxTotal')::numeric, 0))`;
// Orders without a snapshot subtotal (imported/legacy) have no known plan discount.
const ORDER_LIST = sql`coalesce((${orders.pricingSnapshot}->>'subtotal')::numeric, ${ORDER_NET} + ${COUPON_TOTAL})`;
const COUPONS_PER_TIFFIN = sql`(${COUPON_TOTAL} / nullif(${orders.tiffinCount}, 0))`;
export const LIST_PER_TIFFIN = sql`(${ORDER_LIST} / nullif(${orders.tiffinCount}, 0))`;
const PLAN_DISCOUNT_PER_TIFFIN = sql`(greatest(${ORDER_LIST} - ${ORDER_NET} - ${COUPON_TOTAL}, 0) / nullif(${orders.tiffinCount}, 0))`;
// Still owed per tiffin: order total ex tax less what was paid ex tax (before refunds). A half-paid
// order owes half; an order nobody paid owes all of it.
const UNPAID_PER_TIFFIN = sql`greatest(
  ((${orders.total}::numeric - coalesce((${orders.pricingSnapshot}->>'taxTotal')::numeric, 0)) - ${CAPTURED_NET})
  / nullif(${orders.tiffinCount}, 0), 0)`;


/**
 * Delivered tiffins in the window — same predicate as tiffin-counts.ts
 * `deliveredTiffinCount` (scheduled AND confirmed delivered),
 * re-expressed in SQL so we don't load every row. Revenue is spread across that
 * order's tiffinCount, then attributed to the delivery DATE, never the payment date.
 *
 * An order earns what it was actually paid ex tax, less refunds (partial payments earn
 * the paid share); the unpaid remainder of an order is reported as `unpaidRevenue`. Every
 * delivered tiffin still carries its food and driver cost, because that food
 * went out whether or not it was paid for.
 */
export async function getProfitabilityReport(opts: {
  month: string;
  grain: Grain;
  now?: number;
  scope: AnalyticsScope;
}): Promise<ProfitabilityReport> {
  const now = opts.now ?? Date.now();
  const grain = opts.grain;
  const month = opts.month;
  const { scope } = opts;
  const assumptions = await getProfitabilityAssumptions();
  const timezone = scope.tz;
  // The page folds the month/grain nav into the scope (navScope), so the scope's range is the one shown.
  const bounds = { from: isoDateInZone(scope.fromMs, timezone), to: isoDateInZone(scope.toMs, timezone) };
  const { from, to } = bounds.from <= bounds.to ? bounds : { from: bounds.to, to: bounds.from };
  const orderWhere = ordersScope(scope);

  const delivered = deliveredBase(scope, from, to);

  const hasNoOrgs = noOrgs(scope);
  const [earnedRows, cashDays, totals, [nextCutoff], [migrated], [migratedAddons], foodByDate] = await Promise.all([
    hasNoOrgs
      ? []
      : db
          .select({
            date: deliveries.deliveryDate,
            tiffins: sql<number>`coalesce(sum(${deliveries.tiffinUnits}), 0)::int`,
            // A free tiffin earns nothing (and is not owed), but stays in `tiffins` so its food and driver cost count.
            revenue: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${deliveries.complimentaryNote} is null
              then ${deliveries.tiffinUnits}::numeric * ${EARNED_PER_TIFFIN} end), 0)::float`,
            coupons: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${deliveries.complimentaryNote} is null
              then ${deliveries.tiffinUnits}::numeric * ${COUPONS_PER_TIFFIN} end), 0)::float`,
            listValue: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${deliveries.complimentaryNote} is null
              then ${deliveries.tiffinUnits}::numeric * ${LIST_PER_TIFFIN} end), 0)::float`,
            planDiscounts: sql<number>`coalesce(sum(case when ${HAS_CAPTURED} and ${deliveries.complimentaryNote} is null
              then ${deliveries.tiffinUnits}::numeric * ${PLAN_DISCOUNT_PER_TIFFIN} end), 0)::float`,
            unpaidRevenue: sql<number>`round(coalesce(sum(case when ${deliveries.complimentaryNote} is null
              then ${deliveries.tiffinUnits}::numeric * ${UNPAID_PER_TIFFIN} end), 0), 2)::float`,
          })
          .from(deliveries)
          .innerJoin(orders, eq(deliveries.orderId, orders.id))
          .where(deliveredWhere(scope, from, to))
          .groupBy(deliveries.deliveryDate),
    revenueBy(scope, "day"),
    revenueTotals(scope),
    hasNoOrgs
      ? [{ at: null }]
      : db
          .select({ at: sql<number | null>`min(${deliveries.cutoffAt})` })
          .from(deliveries)
          .innerJoin(orders, eq(deliveries.orderId, orders.id))
          .where(
            and(
              eq(deliveries.status, "scheduled"),
              sql`${deliveries.cutoffAt} > ${now}`,
              sql`${deliveries.optimoCompletionStatus} is distinct from 'success'`,
              gte(deliveries.deliveryDate, from),
              lte(deliveries.deliveryDate, to),
              orderWhere,
            ),
          ),
    hasNoOrgs
      ? [{ n: 0 }]
      : db
          .select({ n: sql<number>`coalesce(sum(${deliveries.tiffinUnits}), 0)::int` })
          .from(deliveries)
          .innerJoin(orders, eq(deliveries.orderId, orders.id))
          .where(and(...delivered, WP_MIGRATED)),
    hasNoOrgs
      ? [{ n: 0 }]
      : db
          .select({ n: sql<number>`count(*)::int` })
          .from(payments)
          .innerJoin(orders, eq(payments.orderId, orders.id))
          .where(and(orderWhere, WP_MIGRATED, inArray(payments.status, CAPTURED), sql`${payments.addonRequest} is not null`, dateWhere(moneyDate, scope))),
    foodCostByDate(scope, from, to),
  ]);

  const earnedByDate = new Map(earnedRows.map((r) => [isoDate(r.date), r]));
  // Cash is net collected: gross captured minus refunds on the paid basis, by capture / refund day.
  const cashByDate = new Map(cashDays.map((d) => [d.key, d.gross - d.refundsExSurcharge]));

  // To date: days after today carry no revenue yet and no share of the monthly costs, so every figure below comes from this one list.
  const today = isoDateInZone(now, timezone);
  const daily = eachDate(from, to < today ? to : today).map((date) =>
    decorateDay(
      {
        date,
        tiffins: earnedByDate.get(date)?.tiffins ?? 0,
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
  // Equal to the Revenue tab's Net collected by construction, not a sum of rounded days.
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
    tiffinsWithoutRate: round2(foodDays.reduce((s, d) => s + d.tiffinsWithoutRate, 0)),
    unratedCategories: [...new Set(foodDays.flatMap((d) => d.unratedCategories))].sort(),
  };
}

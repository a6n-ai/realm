import { eachDate, isoDateInZone } from "@foundry/commons/util/dates";
import { round2 } from "@foundry/commons/util/money";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { paymentMethod } from "@/db/d1/schema/orders";
import { chartPeriod } from "@/lib/analytics/buckets";
import { clampToToday } from "@/lib/analytics/clamp";
import { periodKey } from "@/lib/analytics/profitability";
import {
  grainForRange,
  presentPaymentStatuses,
  summarizeDiscounts,
  type PaymentStatusSlice,
  type RevenueSummary,
} from "@/lib/analytics/revenue";
import {
  REVENUE_COHORT_COLOR,
  REVENUE_COHORT_LABEL,
  REVENUE_COHORT_ORDER,
  type RevenueCohortKey,
  type RevenueCohortSlice,
} from "@/lib/analytics/revenue-cohorts";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { paymentMethodLabel } from "@/lib/payments/method-label";
import { inStatuses, PAID, PENDING } from "@/lib/payments/status";
import { freeTiffins, methodWhere, moneyDate, paymentsByStatus, revenueBy, revenueTotals } from "./metrics/money.d1";
import { dateWhere, noOrgs, ordersScope } from "./metrics/scope.d1";

export type { RevenueSummary, PaymentStatusSlice, RevenueCohortSlice };

/** `daily` is net revenue per calendar day whatever the trend's grain, for the calendar. */
export type RevenueReport = RevenueSummary & {
  byStatus: PaymentStatusSlice[];
  daily: { iso: string; net: number }[];
  /** Value given away as complimentary tiffins; beside revenue, not in it. */
  free: Awaited<ReturnType<typeof freeTiffins>>;
};

export const REVENUE_METHODS = paymentMethod.enumValues;

/** One row per order with a settled payment in the window: its paid amount and snapshot, for discount lines. */
async function settledOrderRows(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({
      orderId: s.orders.id,
      amountCents: sql<number>`cast(coalesce(sum(${s.payments.amount}), 0) as integer)`,
      orderTotal: s.orders.total,
      snapshot: s.orders.pricingSnapshot,
      staffCodes: sql<string>`(
        select json_group_array(json_object('code', ${s.coupons.code}, 'owner', ${s.users.name})) from ${s.couponRedemptions}
        inner join ${s.coupons} on ${s.coupons.id} = ${s.couponRedemptions.couponId}
        left join ${s.users} on ${s.users.id} = ${s.coupons.ownerUserId}
        where ${s.couponRedemptions.orderId} = ${s.orders.id} and ${s.coupons.kind} in ('rep_daily', 'rep_code'))`,
    })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.payments.orderId, s.orders.id))
    .where(and(ordersScope(scope), methodWhere(scope), inArray(s.payments.status, [...PAID]), dateWhere(moneyDate, scope)))
    .groupBy(s.orders.id);
  return rows.map((r) => {
    let staffCodes: { code: string; owner: string | null }[] = [];
    if (typeof r.staffCodes === "string") {
      try {
        const parsed = JSON.parse(r.staffCodes);
        if (Array.isArray(parsed)) staffCodes = parsed;
      } catch {
        staffCodes = [];
      }
    } else if (Array.isArray(r.staffCodes)) {
      staffCodes = r.staffCodes;
    }
    return {
      orderId: String(r.orderId),
      amount: round2(Number(r.amountCents) / 100),
      orderTotal: Number(r.orderTotal),
      snapshot: r.snapshot,
      staffCodes,
    };
  });
}

export async function getRevenueReport(db: Db, scope: AnalyticsScope, now = Date.now()): Promise<RevenueReport> {
  const from = isoDateInZone(scope.fromMs, scope.tz);
  const to = isoDateInZone(scope.toMs, scope.tz);
  const grain = grainForRange(from, to);
  const [totals, days, statusRows, methods, orderRows, free] = await Promise.all([
    revenueTotals(db, scope),
    revenueBy(db, scope, "day"),
    paymentsByStatus(db, scope),
    revenueBy(db, scope, "method"),
    settledOrderRows(db, scope),
    freeTiffins(db, scope, now),
  ]);

  const buckets = new Map<string, { netSales: number; collected: number }>();
  const shown = clampToToday({ from, to }, scope.tz, now);
  for (const day of shown ? eachDate(shown.from, shown.to) : []) buckets.set(periodKey(day, grain), { netSales: 0, collected: 0 });
  for (const d of days) {
    const b = buckets.get(periodKey(d.key, grain));
    if (!b) continue;
    b.netSales += d.net;
    b.collected += d.gross;
  }

  const disc = summarizeDiscounts(orderRows);
  const pending = statusRows.filter((r) => inStatuses(PENDING, r.status));

  return {
    from,
    to,
    grain,
    kpis: {
      gross: totals.gross,
      netRevenue: totals.net,
      tax: totals.tax,
      refunds: totals.refunds,
      refundsExSurcharge: totals.refundsExSurcharge,
      unlinkedRefunds: totals.unlinkedRefunds,
      surcharge: totals.surcharge,
      netCollected: round2(totals.gross - totals.refundsExSurcharge),
      payments: totals.payments,
      orders: disc.orders,
      avgOrderValue: disc.orders > 0 ? round2(totals.net / disc.orders) : null,
      listPrice: disc.listPrice,
      discounts: disc.discounts,
      discountRatePct: disc.listPrice > 0 ? round2((disc.discounts / disc.listPrice) * 100) : null,
      pendingAmount: round2(pending.reduce((acc, r) => acc + r.amount, 0)),
      pendingCount: pending.reduce((acc, r) => acc + r.count, 0),
    },
    trend: [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, b]) => ({ ...chartPeriod(key, grain), netSales: round2(b.netSales), collected: round2(b.collected) })),
    byMethod: methods
      .filter((m) => m.net !== 0)
      .map((m) => ({ method: paymentMethodLabel(m.key), key: m.key, amount: m.net }))
      .sort((a, b) => b.amount - a.amount),
    discounts: disc.lines,
    byStatus: presentPaymentStatuses(statusRows),
    daily: days.map((d) => ({ iso: d.key, net: d.net })),
    free,
  };
}

const COHORT_OF: Record<string, RevenueCohortKey> = { renewal: "renewals", new: "new", trial: "trials" };

export async function getRevenueCohortMix(
  db: Db,
  scope: AnalyticsScope,
): Promise<{ slices: RevenueCohortSlice[]; totalAmount: number; totalCount: number }> {
  const rows = await revenueBy(db, scope, "cohort");
  const slices = REVENUE_COHORT_ORDER.map((key) => {
    const mine = rows.filter((r) => COHORT_OF[r.key] === key);
    return {
      key,
      label: REVENUE_COHORT_LABEL[key],
      amount: round2(mine.reduce((acc, r) => acc + r.net, 0)),
      count: mine.reduce((acc, r) => acc + r.settledPayments, 0),
      color: REVENUE_COHORT_COLOR[key],
    };
  });
  return {
    slices,
    totalAmount: round2(slices.reduce((acc, r) => acc + r.amount, 0)),
    totalCount: slices.reduce((acc, r) => acc + r.count, 0),
  };
}

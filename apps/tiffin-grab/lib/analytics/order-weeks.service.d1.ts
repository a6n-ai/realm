import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { deliveredWhere } from "./delivered-where.d1";
import { foodCostByTrip } from "./food-cost.service.d1";
import { noOrgs } from "./metrics/scope.d1";
import {
  groupOrderCosts,
  groupOrderWeeks,
  type OrderCostRow,
  type OrderCostTrip,
  type OrderPeriod,
  type OrderWeek,
} from "./order-weeks.service.pure";
import { getProfitabilityAssumptions } from "./profitability-settings.d1";
import { EARNED_PER_TIFFIN, HAS_CAPTURED, LIST_PER_TIFFIN, NET_PER_TIFFIN } from "./profitability.service.d1";

export {
  groupOrderCosts,
  groupOrderWeeks,
  type OrderCostRow,
  type OrderCostTrip,
  type OrderPeriod,
  type OrderWeek,
};

async function loadOrderCostTrips(
  db: Db,
  scope: AnalyticsScope,
  from: string,
  to: string,
  now = Date.now(),
): Promise<{ trips: OrderCostTrip<string>[]; driverPerTiffin: number }> {
  if (noOrgs(scope)) return { trips: [], driverPerTiffin: 0 };
  const [assumptions, earned, food] = await Promise.all([
    getProfitabilityAssumptions(db),
    db
      .select({
        deliveryId: s.deliveries.id,
        orderId: s.orders.id,
        deliveryDate: s.deliveries.deliveryDate,
        tiffins: s.deliveries.tiffinUnits,
        free: sql<number>`(${s.deliveries.complimentaryNote} is not null)`,
        revenue: sql<number>`coalesce(case when ${HAS_CAPTURED} and ${s.deliveries.complimentaryNote} is null
          then cast(${s.deliveries.tiffinUnits} as real) * ${EARNED_PER_TIFFIN} end, 0.0)`,
        orderPublicId: s.orders.id,
        deploymentId: s.orders.deploymentId,
        customer: s.orders.fullName,
        mealSize: s.mealSizes.name,
        paid: sql<number>`${HAS_CAPTURED}`,
        listPerTiffin: sql<number>`coalesce(${LIST_PER_TIFFIN}, 0.0)`,
        netPerTiffin: sql<number>`coalesce(${NET_PER_TIFFIN}, 0.0)`,
      })
      .from(s.deliveries)
      .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
      .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
      .where(deliveredWhere(scope, from, to)),
    foodCostByTrip(db, scope, from, to, now),
  ]);
  const foodByTrip = new Map(food.map((f) => [f.deliveryId, f]));
  return {
    driverPerTiffin: assumptions.driverCostPerTiffin,
    trips: earned.map((e) => {
      const f = foodByTrip.get(e.deliveryId);
      const isFree = Boolean(e.free);
      const isPaid = Boolean(e.paid);
      const tiffins = Number(e.tiffins);
      return {
        orderId: e.orderId,
        deliveryDate: String(e.deliveryDate).slice(0, 10),
        tiffins,
        free: isFree ? tiffins : 0,
        selling: isFree || !isPaid ? 0 : Number(e.listPerTiffin) * tiffins,
        deductions: isFree || !isPaid ? 0 : Math.max(0, Number(e.listPerTiffin) - Number(e.netPerTiffin)) * tiffins,
        revenue: Number(e.revenue),
        food: f?.foodCost ?? 0,
        unrated: (f?.tiffinsWithoutRate ?? 0) > 0,
        order: { orderPublicId: e.orderPublicId, deploymentId: e.deploymentId, customer: e.customer, mealSize: e.mealSize },
      };
    }),
  };
}

export type OrderCostReport = {
  weeks: OrderWeek[];
  byDay: Record<string, OrderCostRow[]>;
};

/**
 * Per-order costing for a delivery window: revenue earned (same per-tiffin share as Profitability),
 * food from cost rates, and driver at the per-tiffin assumption. Monthly overheads stay out of the rows.
 */
export async function getOrderCostReport(
  db: Db,
  scope: AnalyticsScope,
  from: string,
  to: string,
  now = Date.now(),
): Promise<OrderCostReport> {
  const { trips, driverPerTiffin } = await loadOrderCostTrips(db, scope, from, to, now);
  const byDay: Record<string, OrderCostRow[]> = {};
  for (const period of groupOrderCosts(trips, driverPerTiffin, "daily")) {
    byDay[period.key] = period.orders;
  }
  return { weeks: groupOrderCosts(trips, driverPerTiffin, "weekly", { from, to }), byDay };
}

export async function getOrderCostsByDay(
  db: Db,
  scope: AnalyticsScope,
  from: string,
  to: string,
  now = Date.now(),
): Promise<Record<string, OrderCostRow[]>> {
  return (await getOrderCostReport(db, scope, from, to, now)).byDay;
}

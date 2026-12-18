import { orgScope, type Visible, noVisibleOrgs } from "@/lib/tenant/org-scope";
import "server-only";
import { cache } from "@/lib/runtime/request-cache";
import { and, eq, gt, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, orders, plans, users } from "@/db/schema";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { countBy, dailyLabelSheet, type KitchenCount } from "@/lib/menu/daily-labels.service";
import { buildKitchenWeek, type KitchenWeekRow } from "@/lib/overview/kitchen-week";
import { getDailyScorecard } from "../analytics/overview.service";
import { getDeliveriesDaily } from "../analytics/operations.service";
import { countOrders } from "../analytics/metrics/orders";
import { buildAnalyticsScope } from "../analytics/metrics/scope";
import { shapeOverviewSeries, type OverviewSeries } from "./overview-series.shape";
import { getOrdersOverview } from "../orders/orders-stats.service";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { dayStartMs } from "../today/today.service";
import { addDaysIso, DAY_MS } from "@foundry/commons/util/dates";


export { type OverviewDay, type OverviewSeries } from "./overview-series.shape";

/**
 * Sourced from the Analytics daily scorecard, `countOrders` (date range opened up) and the Orders page's
 * `getOrdersOverview`.
 */
export const getOverviewSeries = cache(async (visible: Visible, today: string, now: number): Promise<OverviewSeries> => {
  const { timezone: tz } = await getAppSettings();
  const from14 = addDaysIso(today, -13);
  const monthStart = `${today.slice(0, 8)}01`;
  const from = monthStart < from14 ? monthStart : from14;
  const scope = { ...buildAnalyticsScope({}, visible, tz, now), fromMs: dayStartMs(from, tz), toMs: now };
  const [scorecard, deliveryDays, activePlans, ren, prevRen] = await Promise.all([
    getDailyScorecard(scope, { now }),
    getDeliveriesDaily(scope),
    countOrders({ ...scope, fromMs: 0 }, { status: ["active"] }),
    getOrdersOverview({ from: now - 30 * DAY_MS, to: now }, visible),
    getOrdersOverview({ from: now - 60 * DAY_MS, to: now - 30 * DAY_MS - 1 }, visible),
  ]);
  return shapeOverviewSeries({ today, scorecard, deliveryDays, activePlans, renewals: ren.renewals, prevRenewals: prevRen.renewals });
});
export type DriverLane = { driver: string; stops: number; done: number };

/** Stops per OptimoRoute driver on a day, and how many have a success completion. Unscoped: callers gate on coversAllOrgs. */
export async function getDriverLanes(date: string): Promise<DriverLane[]> {
  const rows = await db
    .select({
      driver: deliveries.routeDriverName,
      stops: sql<number>`cast(count(*) as int)`,
      done: sql<number>`cast(count(*) filter (where ${deliveries.optimoCompletionStatus} = 'success') as int)`,
    })
    .from(deliveries)
    .where(
      and(
        eq(deliveries.deliveryDate, date),
        eq(deliveries.status, "scheduled"),
        gt(deliveries.tiffinUnits, 0),
        isNull(deliveries.mergedIntoDeliveryId),
        isNotNull(deliveries.routeDriverName),
      ),
    )
    .groupBy(deliveries.routeDriverName)
    .orderBy(sql`count(*) desc`);
  return rows.map((r) => ({ driver: r.driver ?? "Unassigned", stops: r.stops, done: r.done }));
}


/** Scheduled tiffins (sum of tiffin_units) per meal plan (Pure Vegetarian, Non-Veg…) for the week starting `monday` and the week before. */
export async function getKitchenWeek(visible: Visible, monday: string): Promise<KitchenWeekRow[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db
    .select({
      mealSize: plans.name,
      date: deliveries.deliveryDate,
      units: sql<number>`cast(coalesce(sum(${deliveries.tiffinUnits}), 0) as int)`,
    })
    .from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId))
    .innerJoin(plans, eq(plans.id, orders.planId))
    .where(
      and(
        eq(deliveries.status, "scheduled"),
        isNull(deliveries.mergedIntoDeliveryId),
        gte(deliveries.deliveryDate, addDaysIso(monday, -7)),
        lte(deliveries.deliveryDate, addDaysIso(monday, 6)),
        orgScope(orders.organizationId, visible),
      ),
    )
    .groupBy(plans.name, deliveries.deliveryDate);
  return buildKitchenWeek(rows.map((r) => ({ mealSize: r.mealSize, date: String(r.date), units: r.units })), monday);
}

/**
 * The kitchen's counts for each day of the week, from the same label sheet the Daily labels page
 * prints (countBy). Days whose menu week is not released have no counts. Not client-scoped (the
 * label sheet is not), so the page shows it to all-scope users only.
 */
export async function getKitchenWeekDishes(monday: string): Promise<{ date: string; counts: KitchenCount[] }[]> {
  const dates = Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
  const keys = (await foodCategoryRef()).filter((c) => c.active).map((c) => c.key);
  const perDate = await Promise.all(dates.map((d) => Promise.all(keys.map((k) => dailyLabelSheet(d, k)))));
  return perDate.map((sheets, i) => ({ date: dates[i]!, counts: countBy(sheets.flatMap((s) => s.labels)) }));
}

export async function staffFirstName(email: string): Promise<string | null> {
  const [row] = await db.select({ name: users.name }).from(users).where(eq(users.email, email)).limit(1);
  return row?.name?.trim().split(/\s+/)[0] || null;
}

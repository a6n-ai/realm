import { and, eq, gt, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { addDaysIso, DAY_MS } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getDailyScorecard } from "@/lib/analytics/overview.service.d1";
import { getDeliveriesDaily } from "@/lib/analytics/operations.service.d1";
import { countOrders } from "@/lib/analytics/metrics/orders.d1";
import { buildAnalyticsScope } from "@/lib/analytics/metrics/scope.pure";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import { countBy } from "@/lib/menu/daily-labels.pure";
import { dailyLabelSheet } from "@/lib/menu/daily-labels.service.d1";
import { getOrdersOverview } from "@/lib/orders/orders-stats.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { dayStartMs } from "@/lib/today/today-core";
import { buildKitchenWeek, type KitchenWeekRow } from "./kitchen-week";
import { shapeOverviewSeries, type OverviewSeries } from "./overview-series.shape";



export async function getOverviewSeries(db: Db, visible: Visible, today: string, now: number): Promise<OverviewSeries> {
  const { timezone: tz } = await getAppSettingsD1(db);
  const from14 = addDaysIso(today, -13);
  const monthStart = `${today.slice(0, 8)}01`;
  const from = monthStart < from14 ? monthStart : from14;
  const scope = { ...buildAnalyticsScope({}, visible, tz, now), fromMs: dayStartMs(from, tz), toMs: now };
  const [scorecard, deliveryDays, activePlans, ren, prevRen] = await Promise.all([
    getDailyScorecard(db, scope, { now }),
    getDeliveriesDaily(db, scope),
    countOrders(db, { ...scope, fromMs: 0 }, { status: ["active"] }),
    getOrdersOverview(db, { from: now - 30 * DAY_MS, to: now }, visible, { timezone: tz, now }),
    getOrdersOverview(db, { from: now - 60 * DAY_MS, to: now - 30 * DAY_MS - 1 }, visible, { timezone: tz, now }),
  ]);
  return shapeOverviewSeries({ today, scorecard, deliveryDays, activePlans, renewals: ren.renewals, prevRenewals: prevRen.renewals });
}

/** Stops per OptimoRoute driver on a day, and how many have a success completion. Unscoped: callers gate on coversAllOrgs. */
export async function getDriverLanes(db: Db, date: string) {
  const rows = await db
    .select({
      driver: s.deliveries.routeDriverName,
      stops: sql<number>`cast(count(*) as integer)`,
      done: sql<number>`cast(count(*) filter (where ${s.deliveries.optimoCompletionStatus} = 'success') as integer)`,
    })
    .from(s.deliveries)
    .where(and(eq(s.deliveries.deliveryDate, date), eq(s.deliveries.status, "scheduled"), gt(s.deliveries.tiffinUnits, 0), isNull(s.deliveries.mergedIntoDeliveryId), isNotNull(s.deliveries.routeDriverName)))
    .groupBy(s.deliveries.routeDriverName)
    .orderBy(sql`count(*) desc`);
  return rows.map((r) => ({ driver: r.driver ?? "Unassigned", stops: r.stops, done: r.done }));
}

/** Scheduled tiffins (sum of tiffin_units) per meal plan for the week starting `monday` and the week before. */
export async function getKitchenWeek(db: Db, visible: Visible, monday: string): Promise<KitchenWeekRow[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db
    .select({ mealSize: s.plans.name, date: s.deliveries.deliveryDate, units: sql<number>`cast(coalesce(sum(${s.deliveries.tiffinUnits}), 0) as integer)` })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(
      and(
        eq(s.deliveries.status, "scheduled"),
        isNull(s.deliveries.mergedIntoDeliveryId),
        gte(s.deliveries.deliveryDate, addDaysIso(monday, -7)),
        lte(s.deliveries.deliveryDate, addDaysIso(monday, 6)),
        orgScope(s.orders.organizationId, visible),
      ),
    )
    .groupBy(s.plans.name, s.deliveries.deliveryDate);
  return buildKitchenWeek(rows.map((r) => ({ mealSize: r.mealSize, date: String(r.date), units: r.units })), monday);
}

/** The kitchen's counts per day of the week from the same label sheet the Daily labels page prints. Not client-scoped: shown to all-scope users only. */
export async function getKitchenWeekDishes(db: Db, visible: Visible, monday: string) {
  const dates = Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
  const keys = (await foodCategoryRef(db)).filter((c) => c.active).map((c) => c.key);
  const perDate = await Promise.all(dates.map((d) => Promise.all(keys.map((k) => dailyLabelSheet(db, d, visible, k)))));
  return perDate.map((sheets, i) => ({ date: dates[i]!, counts: countBy(sheets.flatMap((sh) => sh.labels)) }));
}

export async function staffFirstName(db: Db, email: string): Promise<string | null> {
  const [row] = await db.select({ name: s.users.name }).from(s.users).where(eq(s.users.email, email)).limit(1);
  return row?.name?.trim().split(/\s+/)[0] || null;
}

export type DriverLane = { driver: string; stops: number; done: number };

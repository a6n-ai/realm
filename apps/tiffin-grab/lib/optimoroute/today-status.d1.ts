import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { zonedDateIso } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { requestNow } from "@/lib/dates/request-now";
import { fulfillmentReadyOrder } from "@/lib/deliveries/day-deliveries.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getOptimoRouteStatusD1, nextRoutePushStatusD1 } from "./status.d1";
import { nextPushLine, routeLine, type RouteLine, type RouteLineCounts } from "./route-line";

// Same sendable rows as pushDay / nextRoutePushStatus, for today; the three steps' results are the
// columns each one writes (push: routeSyncedAt, pull routes: route driver, pull completions: optimoCompletionStatus).
async function todayCounts(db: Db, today: string): Promise<RouteLineCounts> {
  const [row] = await db
    .select({
      total: sql<number>`count(*)`,
      sent: sql<number>`count(${s.deliveries.routeSyncedAt})`,
      routed: sql<number>`coalesce(sum(case when ${s.deliveries.routeDriverSerial} is not null or ${s.deliveries.routeDriverName} is not null then 1 else 0 end), 0)`,
      done: sql<number>`count(${s.deliveries.optimoCompletionStatus})`,
      lastSentAt: sql<number | null>`max(${s.deliveries.routeSyncedAt})`,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(eq(s.deliveries.deliveryDate, today), eq(s.deliveries.status, "scheduled"), gt(s.deliveries.tiffinUnits, 0), isNull(s.deliveries.mergedIntoDeliveryId), fulfillmentReadyOrder()));
  return { total: Number(row!.total), sent: Number(row!.sent), routed: Number(row!.routed), done: Number(row!.done), lastSentAt: row!.lastSentAt === null ? null : Number(row!.lastSentAt) };
}

/** Plain data for the sidebar clock card; null (render nothing) unless the viewer may see it. `hasApiKey` is whether the key is set on the Worker. */
export async function getRouteLineD1(db: Db, hasApiKey: boolean): Promise<RouteLine | null> {
  const [canDispatch, canSettings] = await Promise.all([can({ delivery: ["read"] }), can({ settings: ["read"] })]);
  if (!canDispatch && !canSettings) return null;
  const [status, { timezone }] = await Promise.all([getOptimoRouteStatusD1(db, hasApiKey), getAppSettingsD1(db)]);
  const counts = canDispatch && status.installed && status.hasApiKey ? await todayCounts(db, zonedDateIso(requestNow(), timezone)) : null;
  return routeLine({ ...status, canDispatch, canSettings, tz: timezone, counts });
}

/** The next delivery day's push state; same gate as the Dispatch page. */
export async function getNextPushLineD1(db: Db, hasApiKey: boolean): Promise<RouteLine | null> {
  if (!(await can({ delivery: ["read"] }))) return null;
  const [{ installed }, { timezone }] = await Promise.all([getOptimoRouteStatusD1(db, hasApiKey), getAppSettingsD1(db)]);
  if (!installed) return null;
  const status = await nextRoutePushStatusD1(db, zonedDateIso(requestNow(), timezone));
  return status ? nextPushLine(status) : null;
}

import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { fulfillmentReadyOrder } from "@/lib/deliveries/day-deliveries.d1";
import { getIntegrationsConfig } from "@/lib/payments/integrations-config.d1";
import { optimoRouteConfigSchema } from "./config.schema";
import type { OptimoRouteStatus } from "./config";
import type { RoutePushStatus } from "./push-status.types";

/** Safe for the admin UI: says whether a key exists, never what it is. The key is a Worker secret, so the caller says whether it has one. */
export async function getOptimoRouteStatusD1(db: Db, hasApiKey: boolean): Promise<OptimoRouteStatus> {
  const cfg = optimoRouteConfigSchema.parse((await getIntegrationsConfig(db) as Record<string, unknown>).optimoroute ?? {});
  return { installed: cfg.installed, sendLoad: cfg.sendLoad, hasApiKey, duration: cfg.duration };
}

/**
 * The next delivery day after `today` and how many of its stops are on OptimoRoute. Same rows the push sends:
 * scheduled, carrying tiffins, not merged into another day, on a paid (fulfillment-ready) order.
 */
export async function nextRoutePushStatusD1(db: Db, today: string): Promise<RoutePushStatus | null> {
  const sendable = and(eq(s.deliveries.status, "scheduled"), gt(s.deliveries.tiffinUnits, 0), isNull(s.deliveries.mergedIntoDeliveryId), fulfillmentReadyOrder());
  const [next] = await db
    .select({ date: sql<string | null>`min(${s.deliveries.deliveryDate})` })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(sendable, gt(s.deliveries.deliveryDate, today)));
  if (!next?.date) return null;
  const [counts] = await db
    .select({ total: sql<number>`cast(count(*) as integer)`, pushed: sql<number>`cast(count(${s.deliveries.routeSyncedAt}) as integer)` })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(sendable, eq(s.deliveries.deliveryDate, next.date)));
  return { date: next.date, total: counts?.total ?? 0, pushed: counts?.pushed ?? 0 };
}

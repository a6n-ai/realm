import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getRoutes } from "./client";
import { getOptimoRouteConfig } from "./config";
import { driverCodeFor, type PullResult, type PulledStop } from "./pull.pure";

// Nothing here decides an assignment: it only records the one OptimoRoute planned.
const SLICE = 90;

export async function pullRoutes(db: Db, date: string): Promise<PullResult> {
  const [routes, cfg] = await Promise.all([getRoutes(date), getOptimoRouteConfig()]);

  const stops: PulledStop[] = [];
  for (const route of routes) {
    for (const stop of route.stops ?? []) {
      const orderNo = stop.orderNo?.trim();
      if (!orderNo || orderNo === "-") continue;
      // The shared account has a route with driverSerial "": store null, or "" becomes a distinct driver key no config code matches.
      const serial = route.driverSerial?.trim() || null;
      const name = route.driverName?.trim() || null;
      stops.push({ deliveryPublicId: orderNo, driverSerial: serial, driverName: name, driverCode: driverCodeFor(cfg.driverCodes, serial, name), stopNumber: stop.stopNumber ?? null });
    }
  }

  const idByPublicId = new Map<string, string>();
  for (let i = 0; i < stops.length; i += SLICE) {
    const part = stops.slice(i, i + SLICE).map((x) => x.deliveryPublicId);
    const rows = await db.select({ id: s.deliveries.id, publicId: s.deliveries.publicId }).from(s.deliveries).where(inArray(s.deliveries.publicId, part));
    for (const r of rows) idByPublicId.set(r.publicId, r.id);
  }

  const now = Date.now();
  const matchedIds: string[] = [];
  const unknownOrderNos: string[] = [];
  for (const stop of stops) {
    const id = idByPublicId.get(stop.deliveryPublicId);
    if (id == null) {
      // Another source, or a legacy spreadsheet stop numbered by customer name.
      unknownOrderNos.push(stop.deliveryPublicId);
      continue;
    }
    await db.update(s.deliveries)
      .set({ routeDriverSerial: stop.driverSerial, routeDriverName: stop.driverName, routeStopNumber: stop.stopNumber, routeSyncedAt: now })
      .where(eq(s.deliveries.id, id));
    matchedIds.push(id);
  }

  // A delivery pulled off a route must lose its stale assignment, or labels keep printing it into a van that is no longer going there.
  const staleRows = await db.select({ id: s.deliveries.id }).from(s.deliveries).where(and(eq(s.deliveries.deliveryDate, date), isNotNull(s.deliveries.routeSyncedAt)));
  const matched = new Set(matchedIds);
  const stale = staleRows.map((r) => r.id).filter((id) => !matched.has(id));
  for (let i = 0; i < stale.length; i += SLICE) {
    await db.update(s.deliveries)
      .set({ routeDriverSerial: null, routeDriverName: null, routeStopNumber: null, routeSyncedAt: null })
      .where(inArray(s.deliveries.id, stale.slice(i, i + SLICE)));
  }

  return { date, matched: matchedIds.length, cleared: stale.length, unknownOrderNos, stops: stops.filter((x) => idByPublicId.has(x.deliveryPublicId)) };
}

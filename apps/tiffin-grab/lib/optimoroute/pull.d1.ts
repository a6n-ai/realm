import { and, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getRoutes } from "./client";
import { getOptimoRouteConfig } from "./config";
import { orgScope, sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { driverCodeFor, type PullResult, type PulledStop } from "./pull.pure";

// Nothing here decides an assignment: it only records the one OptimoRoute planned.
const SLICE = 90;

/**
 * `visible` limits what is written and reported to the viewer's clients: another client's deliveries are left alone, and stops that name
 * none of ours (the shared account's other business) are not listed. The schedule and the poller pull every client.
 */
export async function pullRoutes(db: Db, date: string, visible: Visible = "all"): Promise<PullResult> {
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
  const foreign = new Set<string>();
  for (let i = 0; i < stops.length; i += SLICE) {
    const part = stops.slice(i, i + SLICE).map((x) => x.deliveryPublicId);
    const rows = await db
      .select({ id: s.deliveries.id, publicId: s.deliveries.publicId, org: s.orders.organizationId })
      .from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .where(inArray(s.deliveries.publicId, part));
    for (const r of rows) {
      if (visible === "all" || (r.org != null && sees(visible, r.org))) idByPublicId.set(r.publicId, r.id);
      else foreign.add(r.publicId);
    }
  }

  const now = Date.now();
  const matchedIds: string[] = [];
  const unknownOrderNos: string[] = [];
  for (const stop of stops) {
    const id = idByPublicId.get(stop.deliveryPublicId);
    if (id == null) {
      // Another source, or a legacy spreadsheet stop numbered by customer name. Hidden from a viewer who sees only some clients.
      if (visible === "all" && !foreign.has(stop.deliveryPublicId)) unknownOrderNos.push(stop.deliveryPublicId);
      continue;
    }
    await db.update(s.deliveries)
      .set({ routeDriverSerial: stop.driverSerial, routeDriverName: stop.driverName, routeStopNumber: stop.stopNumber, routeSyncedAt: now })
      .where(eq(s.deliveries.id, id));
    matchedIds.push(id);
  }

  // A delivery pulled off a route must lose its stale assignment, or labels keep printing it into a van that is no longer going there.
  const staleRows = await db
    .select({ id: s.deliveries.id })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(
      or(and(eq(s.deliveries.deliveryDate, date), isNull(s.deliveries.routeDate)), eq(s.deliveries.routeDate, date)),
      isNotNull(s.deliveries.routeSyncedAt),
      orgScope(s.orders.organizationId, visible),
    ));
  const matched = new Set(matchedIds);
  const stale = staleRows.map((r) => r.id).filter((id) => !matched.has(id));
  for (let i = 0; i < stale.length; i += SLICE) {
    await db.update(s.deliveries)
      .set({ routeDriverSerial: null, routeDriverName: null, routeStopNumber: null, routeSyncedAt: null })
      .where(inArray(s.deliveries.id, stale.slice(i, i + SLICE)));
  }

  return { date, matched: matchedIds.length, cleared: stale.length, unknownOrderNos, stops: stops.filter((x) => idByPublicId.has(x.deliveryPublicId)) };
}

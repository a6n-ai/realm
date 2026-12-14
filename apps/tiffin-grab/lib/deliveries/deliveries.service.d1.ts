// D1 sibling of deliveries.service.ts. Every transaction of the PG service is a locked, guarded commit in the calendar core
// (lib/deliveries/calendar/*, skip.d1, deps.d1); this file is the service-named entry point and ports what the core does not own: the
// plain readers and the status-override wrapper (which resumes a paused day through the pause code, as the PG service did in-transaction).
//
// Not ported on purpose: resolveZoneId (the zone lookup needs the geocoder, so setDeliveryAddress takes it as the injected `zoneFor`),
// loadByPublicId / loadOrderIdByPublicId (ids are the public ids on D1; use `orderIdOfDelivery`).
import { ValidationError } from "@foundry/commons";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { dateCounts } from "@/lib/deliveries/schedule/coverage";
import type { TrialDays } from "@/lib/deliveries/schedule/delivery-days";
import { isWeeklyOption } from "@/lib/schedule/weekly";
import { sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { Calendar, type DeliveryRow, type OrderRow } from "./calendar/calendar";
import { adminSetDeliveryStatus as setStatusOnCalendar, type AdminDeliveryStatus } from "./calendar/status";
import { d1CalendarDeps } from "./calendar/deps.d1";
import type { CalendarDeps, SyncedStop } from "./calendar/deps";
import { releasePausedDaysDetailed } from "./calendar/pause";

export { materializeDeliveries } from "./calendar/materialize";
export { copyDeliverySwaps, dropVoidRows } from "./calendar/moves";
export { skipDelivery } from "./skip.d1";
export { cancelOrderDeliveries as cancelDeliveries } from "./calendar/cancel";
export { completeFinishedOrders, maybeComplete } from "./calendar/complete";
export { shiftMissedDeliveries } from "./calendar/shift-missed";
export { rescheduleDelivery } from "./calendar/reschedule";
export { redeliverTrip } from "./calendar/redeliver";
export { grantComplimentaryTiffin } from "./calendar/complimentary";
export { setDeliveryAddress } from "./calendar/address";
export type { AdminDeliveryStatus };

export const ADMIN_DELIVERY_STATUSES: readonly AdminDeliveryStatus[] = ["upcoming", "delivered", "not_delivered"];

export function isAdminDeliveryStatus(value: string): value is AdminDeliveryStatus {
  return (ADMIN_DELIVERY_STATUSES as readonly string[]).includes(value);
}

/** Rows past their snapshotted cutoff are immutable. cutoff_at is never re-derived. */
export function assertMutable(row: Pick<DeliveryRow, "cutoffAt">, now = Date.now()): void {
  if (isCutoffPassed(row.cutoffAt, now)) throw new ValidationError("This delivery is locked — its cutoff has passed");
}

/**
 * Admin panel view: every row, all statuses, originals and make-ups. Does not hide paused/skipped/cancelled rows.
 * `visible` is required: an order of an organization the caller cannot see lists nothing (fails closed).
 */
export async function listDeliveries(db: Db, orderId: string, visible: Visible): Promise<DeliveryRow[]> {
  const [order] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  if (!order || (visible !== "all" && (order.organizationId == null || !sees(visible, order.organizationId)))) return [];
  return db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId)).orderBy(asc(s.deliveries.deliveryDate));
}

/**
 * Pre-lock lookup: only the order, so we know what to lock before trusting any other column. `visible` is required: a delivery of an
 * organization the caller cannot see reads as not found, the same as a missing one.
 */
export async function orderIdOfDelivery(db: Db, deliveryId: string, visible: Visible): Promise<string> {
  const [row] = await db.select({ orderId: s.deliveries.orderId, organizationId: s.orders.organizationId }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(eq(s.deliveries.id, deliveryId)).limit(1);
  if (!row || (visible !== "all" && (row.organizationId == null || !sees(visible, row.organizationId)))) throw new ValidationError("Delivery not found");
  return row.orderId;
}

export async function isWeeklyOrder(db: Db, frequencyId: string): Promise<boolean> {
  const [freq] = await db.select({ weekdays: s.deliveryFrequencies.weekdays }).from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, frequencyId)).limit(1);
  if (!freq) throw new ValidationError("Delivery frequency not found");
  return isWeeklyOption({ weekdays: freq.weekdays });
}

export const loadPlanDays = (db: Db, order: OrderRow, o: { trial?: TrialDays; weekdaysOnly?: boolean } = {}): Promise<Set<string>> => d1CalendarDeps(db).planDays(order, o);

export type AdminStatusOutcome = {
  /** The stop OptimoRoute still holds for a day put on hold: remove it after the commit. */
  oldStop: SyncedStop | null;
  /** Set when the day was a paused one before cutoff: it was resumed through the pause code; restore these trip dates' stops after the commit. */
  resumed: { restoreDates: string[]; oldStops: SyncedStop[]; refreshIds: string[] } | null;
};

/**
 * Admin override for one delivery's delivered / not-delivered outcome. Ignores the cutoff lock: that lock stops a customer changing a day
 * that has already gone out, which is exactly the case an admin is correcting. Does not move tiffins or touch the pool. A paused day before
 * its cutoff can only be resumed, through the same path as Resume (the whole trip comes back, as the PG service did).
 */
export async function adminSetDeliveryStatus(db: Db, deliveryId: string, status: AdminDeliveryStatus, actorId: string | null, visible: Visible, deps: CalendarDeps, now = Date.now()): Promise<AdminStatusOutcome> {
  const orderId = await orderIdOfDelivery(db, deliveryId, visible);
  const r = await setStatusOnCalendar(db, orderId, deliveryId, status, actorId, deps, now);
  if (r.resume == null) return { oldStop: r.oldStop, resumed: null };
  const cal = await Calendar.load(db, orderId, now);
  const row = cal?.get(deliveryId);
  const days = row ? [...dateCounts(row, cal!.extraDates(row.id)).keys()] : [r.resume];
  const back = await releasePausedDaysDetailed(db, orderId, days, actorId, deps, now);
  return { oldStop: null, resumed: { restoreDates: back.restoreDates, oldStops: back.oldStops, refreshIds: back.refreshIds } };
}

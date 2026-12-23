"use server";

import { NotFoundError, ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { deliveries, orders } from "@/db/d1/schema";
import { parseIsoDate } from "@/lib/dates/iso-date";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { assertCaravanConnected } from "@/lib/caravan/connection";
import { syncDay, type SyncResult } from "@/lib/caravan/sync.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { assertOptimoInstalled } from "@/lib/optimoroute/config";
import { pullCompletions } from "@/lib/optimoroute/completions.d1";
import type { PullCompletionsResult } from "@/lib/optimoroute/completions.pure";
import { pullRoutes } from "@/lib/optimoroute/pull.d1";
import type { PullResult } from "@/lib/optimoroute/pull.pure";
import { assignDriver, getDeliveryActivities, pushDay, pushEarly, pushOneDelivery, removeOneDelivery, removeStops, undoEarly } from "@/lib/optimoroute/push.d1";
import type { DeliveryActivity, PushResult, RemoveResult } from "@/lib/optimoroute/push.pure";
import { currentUserId } from "@/lib/services/session-user.d1";

const log = createLogger("dispatch.actions");
const DISPATCH = "/dashboard/dispatch";

function requireDate(date: string): void {
  if (parseIsoDate(date) == null) throw new ValidationError("A YYYY-MM-DD date is required");
}

/**
 * OptimoRoute orderNos are delivery public ids. Each must be a delivery in the caller's clients; a stop naming none of our deliveries
 * can only be touched by a viewer who sees every client.
 */
async function assertDispatchOrders(orderNos: readonly string[]): Promise<void> {
  const visible = await resolveSessionVisibleOrgIds(await getSession());
  if (visible === "all" || orderNos.length === 0) return;
  const orgOf = new Map<string, string | null>();
  for (let i = 0; i < orderNos.length; i += 90) {
    const rows = await db
      .select({ publicId: deliveries.publicId, org: orders.organizationId })
      .from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .where(inArray(deliveries.publicId, orderNos.slice(i, i + 90)));
    for (const r of rows) orgOf.set(r.publicId, r.org);
  }
  for (const no of orderNos) {
    const org = orgOf.get(no);
    if (org == null || !visible.includes(org)) throw new NotFoundError("Delivery not found");
  }
}

/** The caller's own deliveries on `date`, or undefined when they see every client. */
async function ownDeliveriesOn(date: string): Promise<string[] | undefined> {
  const visible = await resolveSessionVisibleOrgIds(await getSession());
  if (visible === "all") return undefined;
  if (visible.length === 0) return [];
  const out: string[] = [];
  for (let i = 0; i < visible.length; i += 90) {
    const rows = await db
      .select({ publicId: deliveries.publicId })
      .from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .where(and(or(and(eq(deliveries.deliveryDate, date), isNull(deliveries.routeDate)), eq(deliveries.routeDate, date)), inArray(orders.organizationId, visible.slice(i, i + 90))));
    out.push(...rows.map((r) => r.publicId));
  }
  return out;
}

/** Best effort: the work already succeeded on OptimoRoute, so a failed pull only leaves stale driver fields until the next pull. */
async function pullAfter(date: string): Promise<void> {
  try {
    await pullRoutes(db, date, await resolveSessionVisibleOrgIds(await getSession()));
  } catch (e) {
    log.error({ err: e, date }, "pullRoutes after dispatch action failed");
  }
}

/** Sends the day's stops to OptimoRoute. Staff-only and idempotent: re-running after a partial failure re-sends everything, a no-op for stops that already match. */
export async function pushDayAction(date: string): Promise<ActionResult<PushResult>> {
  // The Overview's route-push tile and the header badge read the same push status.
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH, ["/dashboard", "layout"]] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    return pushDay(db, d1CalendarDeps(db), date, await currentUserId(), await ownDeliveriesOn(date));
  });
}

/** Sends `fromDate`'s deliveries with `routeDate`'s route. The calendar is untouched; see pushEarly. */
export async function pushEarlyAction(fromDate: string, routeDate: string): Promise<ActionResult<PushResult>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH, ["/dashboard", "layout"]] }, async () => {
    requireDate(fromDate);
    requireDate(routeDate);
    await assertOptimoInstalled();
    const out = await pushEarly(db, d1CalendarDeps(db), fromDate, routeDate, await currentUserId(), await resolveSessionVisibleOrgIds(await getSession()));
    await pullAfter(routeDate);
    return out;
  });
}

/**
 * Sends the chosen days on `routeDate`'s route. A later day goes out early (see pushEarly); `routeDate` itself is optional, so a day can
 * carry other days' deliveries without re-sending its own.
 */
export async function pushDaysAction(routeDate: string, days: string[]): Promise<ActionResult<PushResult>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH, ["/dashboard", "layout"]] }, async () => {
    requireDate(routeDate);
    days.forEach(requireDate);
    const chosen = [...new Set(days)].sort();
    if (chosen.length === 0) throw new ValidationError("Pick at least one day to send");
    if (chosen.length > 7 || chosen.some((d) => d < routeDate)) throw new ValidationError("Only this day and later days of the week can go on this route");
    await assertOptimoInstalled();
    const deps = d1CalendarDeps(db);
    const actor = await currentUserId();
    const visible = await resolveSessionVisibleOrgIds(await getSession());
    const sent: PushResult[] = [];
    for (const day of chosen) {
      sent.push(day === routeDate ? await pushDay(db, deps, routeDate, actor, await ownDeliveriesOn(routeDate)) : await pushEarly(db, deps, day, routeDate, actor, visible));
    }
    await pullAfter(routeDate);
    return {
      date: routeDate,
      pushed: sent.reduce((n, r) => n + r.pushed, 0),
      failed: sent.reduce((n, r) => n + r.failed, 0),
      staleCount: Math.max(0, ...sent.map((r) => r.staleCount)),
      outcomes: sent.flatMap((r) => r.outcomes),
    };
  });
}

/** Takes early-sent deliveries off `routeDate`'s route; they go out on their own day again. */
export async function undoEarlyAction(routeDate: string): Promise<ActionResult<{ released: number; failed: number }>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH, ["/dashboard", "layout"]] }, async () => {
    requireDate(routeDate);
    await assertOptimoInstalled();
    return undoEarly(db, routeDate, await currentUserId(), await resolveSessionVisibleOrgIds(await getSession()));
  });
}

/** Sends the day's stops to Caravan and removes TiffinGrab ones no longer scheduled; safe to repeat. */
export async function sendToCaravanAction(date: string): Promise<ActionResult<SyncResult>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH] }, async () => {
    requireDate(date);
    await assertCaravanConnected();
    return syncDay(db, date, await resolveSessionVisibleOrgIds(await getSession()));
  });
}

/** Pushes only the named deliveries (the rows with no driver yet), then pulls so any OptimoRoute already routed show their driver. */
export async function pushUnassignedAction(date: string, orderNos: string[]): Promise<ActionResult<PushResult>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    if (orderNos.length === 0) throw new ValidationError("No unassigned deliveries to push");
    await assertDispatchOrders(orderNos);
    const out = await pushDay(db, d1CalendarDeps(db), date, await currentUserId(), orderNos);
    await pullAfter(date);
    return out;
  });
}

/**
 * Removes stops from OptimoRoute. Destructive, so the caller names the exact stops: there is no "remove everything stale" call. The
 * removal re-checks staleness against a fresh read, so a stop that went live again is skipped.
 */
export async function removeStopsAction(date: string, orderNos: string[]): Promise<ActionResult<RemoveResult>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    if (orderNos.length === 0) throw new ValidationError("Select at least one stop to remove");
    await assertDispatchOrders(orderNos);
    return removeStops(db, d1CalendarDeps(db), date, orderNos, await currentUserId());
  });
}

/** Reads OptimoRoute's planned routes back onto our deliveries. Safe to re-run: it overwrites assignments and clears any no longer on a route. */
export async function pullRoutesAction(date: string): Promise<ActionResult<PullResult>> {
  // Labels print in driver-then-stop order, so they change the moment routes land.
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH, "/dashboard/labels"] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    return pullRoutes(db, date, await resolveSessionVisibleOrgIds(await getSession()));
  });
}

/**
 * Reads OptimoRoute's proof-of-delivery status back for the date. A "success" stop records confirmation; a "failed" stop skips the
 * delivery the way a dispatcher would by hand, pooling the tiffin. Safe to re-run.
 */
export async function pullCompletionsAction(date: string): Promise<ActionResult<PullCompletionsResult>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH, "/dashboard/orders", ["/me", "layout"]] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    return pullCompletions(db, date, await currentUserId(), await resolveSessionVisibleOrgIds(await getSession()));
  });
}

/** Reassigns a stop to a different driver; throws if the order has no planned delivery for that date. */
export async function reassignDriverAction(orderNo: string, date: string, driverSerial: string): Promise<ActionResult> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    await assertDispatchOrders([orderNo]);
    await assignDriver(db, d1CalendarDeps(db), orderNo, date, driverSerial, await currentUserId());
    await pullAfter(date);
  });
}

export async function pushDeliveryAction(orderNo: string, date: string): Promise<ActionResult> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    await assertDispatchOrders([orderNo]);
    await pushOneDelivery(db, d1CalendarDeps(db), orderNo, date, await currentUserId());
    await pullAfter(date);
  });
}

export async function getDeliveryActivitiesAction(orderNo: string): Promise<ActionResult<{ activities: DeliveryActivity[] }>> {
  return staffAction({ guard: { delivery: ["read"] } }, async () => {
    await assertDispatchOrders([orderNo]);
    return { activities: await getDeliveryActivities(db, orderNo) };
  });
}

/** Manual per-row removal from the Dispatch table: force-removes regardless of the day-level stale check. */
export async function removeDeliveryAction(orderNo: string, date: string): Promise<ActionResult> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH] }, async () => {
    requireDate(date);
    await assertOptimoInstalled();
    await assertDispatchOrders([orderNo]);
    await removeOneDelivery(db, orderNo, date, await currentUserId());
    await pullAfter(date);
  });
}

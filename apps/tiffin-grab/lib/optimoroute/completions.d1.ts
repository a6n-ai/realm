// D1 sibling of completions.ts. Turns the driver's action into a tiffin count; driven from our rows because the OptimoRoute account is
// shared and a delivery may have no stop. See completions.pure.ts for the decision rules.
import { eq, inArray, or } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { loadDayDeliveries, type DayDeliveryRow } from "@/lib/deliveries/day-deliveries.d1";
import { skipDelivery } from "@/lib/deliveries/skip.d1";
import { sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { getCompletionDetails, getOrderDetails, getRoutes, type OptimoCompletionDetail, type OptimoStop } from "./client";
import { completionAction, leaveReason, phoneMatches, reportsUnmatched, tiffinsMoved, type ApplyResult, type CompletionAmbiguous, type PullCompletionsResult } from "./completions.pure";
import { normalisePhone } from "./push.pure";
import { removeStopsBestEffort } from "./stops.d1";
import { tripDetail } from "./trip-notes.pure";

export { tiffinsMoved } from "./completions.pure";

/** The one place an OptimoRoute status becomes a delivery change. The pull and the event poller both call it. */
export async function applyCompletion(db: Db, row: DayDeliveryRow, completion: OptimoCompletionDetail | undefined, moved: boolean, actorId: string | null): Promise<ApplyResult> {
  const optimoStatus = completion?.status ?? null;
  const action = completionAction(row.delivery, optimoStatus, moved);
  if (action === "pending") return { kind: "pending" };
  if (action === "leave") return { kind: "leave", reason: leaveReason(row.delivery, moved) };

  const trip = tripDetail(row);
  const completedAtMs = completion?.endTime?.unixTimestamp ? completion.endTime.unixTimestamp * 1000 : Date.now();
  const note = optimoStatus === "success" ? null : (completion?.form?.note?.trim() || null);
  const now = Date.now();

  if (action === "confirm" || action === "restore") {
    await db.update(s.deliveries).set({
      // Back on the route: the holiday tag goes too.
      ...(action === "restore" ? { status: "scheduled" as const, holidayId: null } : {}),
      optimoCompletionStatus: "success",
      optimoCompletedAt: completedAtMs,
      optimoCompletionNote: null,
    }).where(eq(s.deliveries.id, row.delivery.id));
    await db.insert(s.orderActivities).values({
      orderId: row.order.id,
      deliveryId: row.delivery.id,
      type: action === "restore" ? "unskipped" : "route_completed",
      note: "Confirmed delivered via OptimoRoute",
      createdBy: actorId,
      organizationId: row.order.organizationId,
      createdAt: now,
    } as never);
    return { kind: "outcome", outcome: { deliveryPublicId: row.delivery.publicId, customerName: row.order.fullName, optimoStatus, action: "confirmed", tiffinUnits: trip.units, coverage: trip.coverage } };
  }

  let skipError: string | undefined;
  let skipped = false;
  try {
    // The cutoff lock stops a customer changing a day too late. An explicit OptimoRoute failure is the dispatcher case and can arrive after it.
    const out = await skipDelivery(db, row.delivery.id, actorId, { bypassCutoffLock: true });
    skipped = true;
    // Same as the Postgres skip: the stop comes off OptimoRoute once the row is skipped.
    await removeStopsBestEffort(db, [{ publicId: row.delivery.publicId, routeSyncedAt: out.routeSyncedAt }]);
  } catch (e) {
    skipError = e instanceof Error ? e.message : "Unknown error";
  }
  await db.update(s.deliveries).set({ optimoCompletionStatus: optimoStatus, optimoCompletedAt: completedAtMs, optimoCompletionNote: note }).where(eq(s.deliveries.id, row.delivery.id));
  await db.insert(s.orderActivities).values({
    orderId: row.order.id,
    deliveryId: row.delivery.id,
    type: "route_completed",
    note: `OptimoRoute reported delivery failed${note ? `: ${note}` : ""}${skipError ? ` (skip not applied: ${skipError})` : ""}`,
    createdBy: actorId,
    organizationId: row.order.organizationId,
    createdAt: now,
  } as never);
  return { kind: "outcome", outcome: { deliveryPublicId: row.delivery.publicId, customerName: row.order.fullName, optimoStatus, action: skipped ? "skipped" : "skip_failed", skipError, tiffinUnits: trip.units, coverage: trip.coverage } };
}

/** `visible` limits the pull, and so the names it reports, to the viewer's clients; the schedule and the poller pull every client. */
export async function pullCompletions(db: Db, date: string, actorId: string | null = null, visible: Visible = "all"): Promise<PullCompletionsResult> {
  const rows = await loadDayDeliveries(db, date, visible, ["scheduled", "skipped"], "route");
  const movedIds = await movedSourceIds(db, rows.map((row) => row.delivery.id));

  const routes = await getRoutes(date);
  const stops = await withoutForeignStops(db, routes.flatMap((r) => r.stops ?? []).filter((x) => x.id && x.orderNo && x.orderNo !== "-"), visible);
  const ids = stops.map((x) => x.id!);
  const [orderDetails, completions] = await Promise.all([getOrderDetails(ids), getCompletionDetails(ids)]);

  const stopByOrderNo = new Map<string, OptimoStop>();
  const phoneByStopId = new Map<string, string>();
  for (const stop of stops) {
    stopByOrderNo.set(stop.orderNo!, stop);
    const phone = normalisePhone(orderDetails.get(stop.id!)?.customField1);
    if (phone) phoneByStopId.set(stop.id!, phone);
  }
  const byPhone = phoneMatches(
    rows.map((r) => ({ key: r.delivery.publicId, phone: normalisePhone(r.customerPhone) })),
    stops.map((x) => ({ key: x.id!, orderNo: x.orderNo!, phone: phoneByStopId.get(x.id!) ?? "" })),
  );
  const stopById = new Map(stops.map((x) => [x.id!, x]));

  const outcomes: PullCompletionsResult["outcomes"] = [];
  const ambiguous: CompletionAmbiguous[] = [];
  const settled: PullCompletionsResult["settled"] = [];
  const unmatched: PullCompletionsResult["unmatched"] = [];
  let pendingCount = 0;

  for (const row of rows) {
    let stop = stopByOrderNo.get(row.delivery.publicId);
    if (!stop) {
      const hit = byPhone.get(row.delivery.publicId);
      if (hit?.kind === "match") stop = stopById.get(hit.stopKey);
      else if (hit?.kind === "ambiguous") {
        ambiguous.push({ phone: normalisePhone(row.customerPhone), deliveryPublicId: row.delivery.publicId, candidateCount: hit.candidateCount });
        continue;
      }
      if (!stop) {
        if (reportsUnmatched(row.delivery.status)) unmatched.push({ deliveryPublicId: row.delivery.publicId, customerName: row.order.fullName });
        continue;
      }
    }
    const result = await applyCompletion(db, row, completions.get(stop.id!), tiffinsMoved(row, movedIds), actorId);
    if (result.kind === "pending") pendingCount += 1;
    else if (result.kind === "leave") settled.push({ deliveryPublicId: row.delivery.publicId, customerName: row.order.fullName, reason: result.reason });
    else outcomes.push(result.outcome);
  }
  return { date, outcomes, ambiguous, pendingCount, unmatched, settled };
}

/**
 * A viewer who sees some clients must not have another client's stop phone-matched to one of their rows, nor counted among the
 * ambiguous candidates. Stops that name no delivery of ours (the shared account's other business) stay, as they do for the poller.
 */
async function withoutForeignStops(db: Db, stops: OptimoStop[], visible: Visible): Promise<OptimoStop[]> {
  if (visible === "all" || stops.length === 0) return stops;
  const foreign = new Set<string>();
  for (let i = 0; i < stops.length; i += 90) {
    const rows = await db
      .select({ publicId: s.deliveries.publicId, org: s.orders.organizationId })
      .from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .where(inArray(s.deliveries.publicId, stops.slice(i, i + 90).map((x) => x.orderNo!)));
    for (const r of rows) if (r.org == null || !sees(visible, r.org)) foreign.add(r.publicId);
  }
  return stops.filter((x) => !foreign.has(x.orderNo!));
}

/** Source rows that already spawned a make-up or a holiday's added day. Restoring one would count its tiffins twice. */
export async function movedSourceIds(db: Db, deliveryIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  // Two IN lists share the 100-value cap.
  for (let i = 0; i < deliveryIds.length; i += 45) {
    const part = deliveryIds.slice(i, i + 45);
    const children = await db
      .select({ sourceId: s.deliveries.makeupForDeliveryId, holidaySourceId: s.deliveries.holidayExtraForDeliveryId })
      .from(s.deliveries)
      .where(or(inArray(s.deliveries.makeupForDeliveryId, part), inArray(s.deliveries.holidayExtraForDeliveryId, part)));
    for (const child of children) {
      if (child.sourceId != null) out.add(child.sourceId);
      if (child.holidaySourceId != null) out.add(child.holidaySourceId);
    }
  }
  return out;
}

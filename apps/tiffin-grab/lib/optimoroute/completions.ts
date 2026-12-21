import { eq, inArray, or } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, orderActivities } from "@/db/schema";
import { loadDayDeliveries, type DayDeliveryRow } from "@/lib/deliveries/day-deliveries";
import { skipDelivery } from "@/lib/deliveries/deliveries.service";
import { getCompletionDetails, getOrderDetails, getRoutes, type OptimoCompletionDetail, type OptimoStop } from "./client";
import { normalisePhone } from "./push";
import { tripDetail } from "./trip-notes";
import {
  completionAction, leaveReason, phoneMatches, reportsUnmatched, tiffinsMoved,
  type ApplyResult, type CompletionAmbiguous, type CompletionOutcome, type PhoneMatch, type PullCompletionsResult,
} from "./completions.pure";

export { completionAction, leaveReason, phoneMatches, reportsUnmatched, tiffinsMoved, type ApplyResult, type CompletionAmbiguous, type CompletionOutcome, type PhoneMatch, type PullCompletionsResult };

// Turns the driver's action into a tiffin count. Driven from our rows (the OptimoRoute account is shared, and a
// delivery may have no stop). The cutoff is not proof of delivery.
// "success" confirms, and returns a skipped row to scheduled unless its tiffins were already moved. "failed" skips a
// scheduled row; nothing is re-delivered automatically.
// Anything else, or no stop, leaves the row alone. Matches orderNo = delivery publicId first, then phone: the account
// also holds legacy spreadsheet stops keyed by name.

/** The one place an OptimoRoute status becomes a delivery change. Pull and the event poller both call it. */
export async function applyCompletion(
  row: DayDeliveryRow,
  completion: OptimoCompletionDetail | undefined,
  moved: boolean,
  actorId: bigint | null,
): Promise<ApplyResult> {
  const optimoStatus = completion?.status ?? null;
  const action = completionAction(row.delivery, optimoStatus, moved);
  if (action === "pending") return { kind: "pending" };
  if (action === "leave") return { kind: "leave", reason: leaveReason(row.delivery, moved) };

  const trip = tripDetail(row);
  const completedAtMs = completion?.endTime?.unixTimestamp ? completion.endTime.unixTimestamp * 1000 : Date.now();
  const note = optimoStatus === "success" ? null : (completion?.form?.note?.trim() || null);

  if (action === "confirm" || action === "restore") {
    await db.update(deliveries).set({
      // Back on the route: the holiday tag goes too.
      ...(action === "restore" ? { status: "scheduled" as const, holidayId: null } : {}),
      optimoCompletionStatus: "success",
      optimoCompletedAt: completedAtMs,
      optimoCompletionNote: null,
    }).where(eq(deliveries.id, row.delivery.id));
    await db.insert(orderActivities).values({
      orderId: row.order.id,
      deliveryId: row.delivery.id,
      type: action === "restore" ? "unskipped" : "route_completed",
      note: "Confirmed delivered via OptimoRoute",
      createdBy: actorId,
    });
    return {
      kind: "outcome",
      outcome: {
        deliveryPublicId: row.delivery.publicId,
        customerName: row.order.fullName,
        optimoStatus,
        action: "confirmed",
        tiffinUnits: trip.units,
        coverage: trip.coverage,
      },
    };
  }

  let skipError: string | undefined;
  let skipped = false;
  try {
    // skipDelivery's cutoff lock stops a customer changing a day too late. An explicit
    // OptimoRoute failure is the dispatcher case, and it can arrive after that lock.
    await skipDelivery(row.delivery.publicId, actorId, { bypassCutoffLock: true });
    skipped = true;
  } catch (e) {
    skipError = e instanceof Error ? e.message : "Unknown error";
  }
  await db.update(deliveries).set({
    optimoCompletionStatus: optimoStatus,
    optimoCompletedAt: completedAtMs,
    optimoCompletionNote: note,
  }).where(eq(deliveries.id, row.delivery.id));
  await db.insert(orderActivities).values({
    orderId: row.order.id,
    deliveryId: row.delivery.id,
    type: "route_completed",
    note: `OptimoRoute reported delivery failed${note ? `: ${note}` : ""}${skipError ? ` (skip not applied: ${skipError})` : ""}`,
    createdBy: actorId,
  });
  return {
    kind: "outcome",
    outcome: {
      deliveryPublicId: row.delivery.publicId,
      customerName: row.order.fullName,
      optimoStatus,
      action: skipped ? "skipped" : "skip_failed",
      skipError,
      tiffinUnits: trip.units,
      coverage: trip.coverage,
    },
  };
}

export async function pullCompletions(
  date: string,
  actorId: bigint | null = null,
): Promise<PullCompletionsResult> {
  const rows = await loadDayDeliveries(date, ["scheduled", "skipped"]);
  const movedIds = await movedSourceIds(rows.map((row) => row.delivery.id));

  const routes = await getRoutes(date);
  const stops = routes.flatMap((r) => r.stops ?? []).filter((s) => s.id && s.orderNo && s.orderNo !== "-");
  const ids = stops.map((s) => s.id!);

  const [orderDetails, completions] = await Promise.all([
    getOrderDetails(ids),
    getCompletionDetails(ids),
  ]);

  const stopByOrderNo = new Map<string, OptimoStop>();
  const phoneByStopId = new Map<string, string>();
  for (const stop of stops) {
    stopByOrderNo.set(stop.orderNo!, stop);
    const phone = normalisePhone(orderDetails.get(stop.id!)?.customField1);
    if (phone) phoneByStopId.set(stop.id!, phone);
  }
  const byPhone = phoneMatches(
    rows.map((r) => ({ key: r.delivery.publicId, phone: normalisePhone(r.customerPhone) })),
    stops.map((s) => ({ key: s.id!, orderNo: s.orderNo!, phone: phoneByStopId.get(s.id!) ?? "" })),
  );
  const stopById = new Map(stops.map((s) => [s.id!, s]));

  const outcomes: CompletionOutcome[] = [];
  const ambiguous: CompletionAmbiguous[] = [];
  const settled: PullCompletionsResult["settled"] = [];
  let pendingCount = 0;
  const unmatched: { deliveryPublicId: string; customerName: string }[] = [];

  for (const row of rows) {
    let stop = stopByOrderNo.get(row.delivery.publicId);
    if (!stop) {
      const hit = byPhone.get(row.delivery.publicId);
      if (hit?.kind === "match") {
        stop = stopById.get(hit.stopKey);
      } else if (hit?.kind === "ambiguous") {
        ambiguous.push({ phone: normalisePhone(row.customerPhone), deliveryPublicId: row.delivery.publicId, candidateCount: hit.candidateCount });
        continue;
      }
      if (!stop) {
        if (reportsUnmatched(row.delivery.status)) {
          unmatched.push({ deliveryPublicId: row.delivery.publicId, customerName: row.order.fullName });
        }
        continue;
      }
    }

    const result = await applyCompletion(row, completions.get(stop.id!), tiffinsMoved(row, movedIds), actorId);
    if (result.kind === "pending") pendingCount += 1;
    else if (result.kind === "leave") {
      settled.push({ deliveryPublicId: row.delivery.publicId, customerName: row.order.fullName, reason: result.reason });
    } else outcomes.push(result.outcome);
  }
  return { date, outcomes, ambiguous, pendingCount, unmatched, settled };
}

/** Source rows that already spawned a make-up or a holiday's added day. Restoring one would count its tiffins twice. */
export async function movedSourceIds(deliveryIds: bigint[]): Promise<Set<bigint>> {
  if (deliveryIds.length === 0) return new Set();
  const children = await db
    .select({ sourceId: deliveries.makeupForDeliveryId, holidaySourceId: deliveries.holidayExtraForDeliveryId })
    .from(deliveries)
    .where(or(inArray(deliveries.makeupForDeliveryId, deliveryIds), inArray(deliveries.holidayExtraForDeliveryId, deliveryIds)));
  const ids = new Set<bigint>();
  for (const child of children) {
    if (child.sourceId != null) ids.add(child.sourceId);
    if (child.holidaySourceId != null) ids.add(child.holidaySourceId);
  }
  return ids;
}

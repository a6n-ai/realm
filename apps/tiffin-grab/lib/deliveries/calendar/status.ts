import { ValidationError } from "@foundry/commons";
import { zonedDateIso } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { LABEL_STATUS } from "@/lib/deliveries/label-status";
import { humanDate } from "@/lib/deliveries/view";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { ENDED, inOrderStatuses } from "@/lib/orders/status";
import { Calendar, type DeliveryRow } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";

export type AdminDeliveryStatus = "upcoming" | "delivered" | "not_delivered";

export type AdminStatusResult = {
  /** Set when the row was a hold that went on the route: the caller removes its OptimoRoute stop after the commit. */
  oldStop: SyncedStop | null;
  /** Set when the day is a paused one before cutoff: nothing was written, the caller resumes it through the pause code. */
  resume: string | null;
};

const customerPaused = (r: Pick<DeliveryRow, "status" | "holidayId">) => r.status === "paused" && r.holidayId == null;

/**
 * Admin override for one delivery's delivered / not-delivered outcome. Ignores the cutoff lock: that lock stops a customer changing a day
 * that has already gone out, which is the case an admin corrects. Does not move tiffins or touch the pool. A row whose tiffins already live
 * on another day is refused (editing it would count them twice). A paused day before cutoff only resumes: returned as `resume`, not done here.
 */
export async function adminSetDeliveryStatus(
  db: Db,
  orderId: string,
  deliveryId: string,
  status: AdminDeliveryStatus,
  actorId: string | null,
  deps: CalendarDeps,
  now = Date.now(),
): Promise<AdminStatusResult> {
  return withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    const found = cal?.get(deliveryId);
    if (!cal || !found) throw new ValidationError("Delivery not found");
    const order = cal.order;
    // A paused day past its cutoff did not go out: it is a hold first, then the rules for a hold apply.
    if (customerPaused(found) && isCutoffPassed(found.cutoffAt, now)) cal.lapsePaused(now);
    const row = cal.get(deliveryId)!;

    if (row.status === "cancelled") throw new ValidationError("A cancelled delivery cannot be changed");
    if (row.status === "paused" && row.holidayId != null) throw new ValidationError("The kitchen is closed that day. Remove the holiday to bring this delivery back.");
    if (row.mergedIntoDeliveryId != null || row.tiffinUnits === 0 || cal.movedAway(row.id)) throw new ValidationError("This delivery's tiffins were moved. Change the day they moved to.");
    if (inOrderStatuses(ENDED, order.status)) throw new ValidationError("This subscription can no longer be changed");

    // Nothing goes back onto a day the kitchen is closed.
    if (status === "upcoming" && row.status !== "scheduled") {
      const closed = cal.holiday(row.deliveryDate);
      if (closed) throw new ValidationError(`Kitchen is closed on ${humanDate(row.deliveryDate)}: ${closed.name}`);
    }
    if (row.status === "paused") {
      if (status !== "upcoming") throw new ValidationError("Resume this day first");
      await cal.commit(still); // keeps what lapsePaused may have written for other rows; nothing for this one
      return { oldStop: null, resume: row.deliveryDate };
    }

    // Delivered only once confirmed (OptimoRoute or an admin); the cutoff alone proves nothing.
    const current: AdminDeliveryStatus = row.status === "skipped" ? "not_delivered" : row.optimoCompletionStatus === "success" ? "delivered" : "upcoming";
    if (current === status) { await cal.commit(still); return { oldStop: null, resume: null }; }
    // A delivered stop that went out on the route is OptimoRoute's to call: the next pull would flip a staff change straight back.
    if (current === "delivered" && row.routeSyncedAt != null) {
      throw new ValidationError("OptimoRoute confirmed this delivered. Give a complimentary tiffin instead, or fix the stop in OptimoRoute.");
    }
    // A staff hold is final for that day: the stop was pulled and the kitchen planned without it. An OptimoRoute failure can still be corrected.
    if (row.status === "skipped" && row.optimoCompletionStatus !== "failed") {
      throw new ValidationError("An on-hold tiffin can't go back to this day. Release it to a new day instead.");
    }

    const tz = (await deps.settings(order)).timezone;
    const dayCame = row.deliveryDate <= zonedDateIso(now, tz);
    if (status === "delivered" && !dayCame) throw new ValidationError("This delivery's day hasn't come yet, so it can't be marked Delivered.");

    const wasScheduled = row.status === "scheduled";
    const synced: SyncedStop = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
    let label: string;
    switch (status) {
      case "upcoming":
        cal.update(row.id, { status: "scheduled", optimoCompletionStatus: null, optimoCompletedAt: null, optimoCompletionNote: null });
        label = isCutoffPassed(row.cutoffAt, now) ? LABEL_STATUS.awaitingConfirmation : "Upcoming";
        break;
      case "delivered":
        cal.update(row.id, { status: "scheduled", optimoCompletionStatus: "success", optimoCompletedAt: row.optimoCompletedAt ?? now, optimoCompletionNote: null });
        label = "Delivered";
        break;
      case "not_delivered":
        // Once the day has come, staff are saying the drop didn't happen: record it the way an OptimoRoute failure is recorded. Before the day it is a hold.
        cal.update(row.id, dayCame
          ? { status: "skipped", optimoCompletionStatus: "failed", optimoCompletedAt: now, optimoCompletionNote: "Marked not delivered by staff" }
          : { status: "skipped", ...(row.optimoCompletionStatus === "success" ? { optimoCompletionStatus: null, optimoCompletedAt: null, optimoCompletionNote: null } : {}) });
        label = dayCame ? LABEL_STATUS.notDelivered : LABEL_STATUS.onHold;
        break;
      default: {
        const unreachable: never = status;
        throw new ValidationError(`Unknown delivery status: ${unreachable}`);
      }
    }
    cal.activity({ deliveryId: row.id, type: status === "not_delivered" ? "skipped" : wasScheduled ? "note" : "unskipped", note: `Admin set delivery status to ${label}`, createdBy: actorId });
    await cal.commit(still);
    return { oldStop: status === "not_delivered" ? synced : null, resume: null };
  });
}

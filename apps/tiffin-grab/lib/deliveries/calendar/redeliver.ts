import { ValidationError } from "@foundry/commons";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { nextOpenPlanDay } from "@/lib/deliveries/next-open-day";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { ENDED, inOrderStatuses } from "@/lib/orders/status";
import { cutoffAtFor } from "@/lib/settings/cutoff-hour";
import { Calendar } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { moveTrip } from "./moves";

export type RedeliverResult = { targetDate: string; merged: boolean; oldStop: SyncedStop; targetId: string };

/**
 * Staff-only (the caller enforces it): OUR failure, the driver could not deliver, so the whole trip is re-delivered on the order's next
 * delivery day and merged there. Refuses with a ValidationError when no eligible next day exists. One atomic commit.
 */
export async function redeliverTrip(db: Db, deliveryId: string, actorId: string | null, deps: CalendarDeps, now = Date.now()): Promise<RedeliverResult> {
  const [pre] = await db.all<{ order_id: string }>(sql`SELECT order_id FROM deliveries WHERE id = ${deliveryId}`);
  if (!pre) throw new ValidationError("Delivery not found");
  return withOrderLock(pre.order_id, async (still) => {
    const cal = await Calendar.load(db, pre.order_id, now);
    const live = cal?.get(deliveryId);
    if (!cal || !live) throw new ValidationError("Delivery not found");
    const order = cal.order;
    if (order.trialLength != null) throw new ValidationError("A trial can only have its dishes edited.");
    const row = { ...live };
    if (row.status !== "scheduled") throw new ValidationError(`Cannot re-deliver a ${row.status} delivery`);
    if (inOrderStatuses(ENDED, order.status)) throw new ValidationError("This subscription can no longer be re-delivered");

    const settings = await deps.settings(order);
    const today = appTodayIso(settings.timezone, now);
    // A weekly drop goes after the last drop, as shiftMissedDeliveries does: merged into the next one it would break the 3-tiffin cap.
    const weekly = await deps.isWeekly(order);
    const max = cal.tail();
    const targetDate = await nextOpenPlanDay(weekly && max && max > row.deliveryDate ? max : row.deliveryDate, {
      days: await deps.planDays(order, { weekdaysOnly: true }),
      maxPlanDays: 30,
      skip: (cursor) => {
        if (cal.holiday(cursor)) return true;
        if (cursor < today || isCutoffPassed(cutoffAtFor(cursor, settings), now)) return true;
        const occupant = cal.byDate(cursor);
        return occupant != null && occupant.status !== "scheduled";
      },
    });
    if (!targetDate) throw new ValidationError("No upcoming delivery day to re-deliver on");

    cal.update(row.id, { status: "skipped" });
    const moved = await moveTrip(cal, await deps.moveEnv(order), row, targetDate, cutoffAtFor(targetDate, settings), null, order.persons, false, weekly);
    cal.activity({ deliveryId: row.id, type: "skipped", note: `Re-delivered on ${targetDate} (driver could not deliver)`, createdBy: actorId });
    cal.activity({ deliveryId: moved.id, type: "pool_scheduled", note: `Re-delivery of ${row.deliveryDate}${moved.merged ? " (merged)" : ""}`, createdBy: actorId });
    await cal.commit(still);
    return { targetDate, merged: moved.merged, oldStop: { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt }, targetId: moved.id };
  });
}

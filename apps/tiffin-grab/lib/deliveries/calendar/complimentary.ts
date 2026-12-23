import { ValidationError, parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { allowedDaysError, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { complimentaryBlocker } from "@/lib/orders/display-status";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { cutoffAtFor } from "@/lib/settings/cutoff-hour";
import { Calendar } from "./calendar";
import type { CalendarDeps } from "./deps";
import { assertNotHoliday, dropVoidRows } from "./moves";

const NOTE_MAX = 300;

export type ComplimentaryResult = {
  deliveryId: string;
  reopened: boolean;
  /** The customer notice to enqueue (idempotent on `dedupeKey`), or null when staff chose not to notify. */
  notice: { recipientId: string; date: string; reason: string; dedupeKey: string; deploymentId: string | null } | null;
};

/**
 * Staff gives one free tiffin on `date` (persons units, like any plan day). Tracked in orders.complimentary_tiffins, never tiffin_count, so
 * pricing and Bills stay untouched. A plan that is over reopens to active. One grant per day: the date must be a free delivery weekday of this
 * plan, before its cutoff, outside any other running plan of the customer. `forDeliveryId` optionally names the past delivery it makes up for,
 * at most once (also enforced by the unique complimentary_for_delivery_id).
 */
export async function grantComplimentaryTiffin(
  db: Db,
  orderId: string,
  input: { date: string; note: string; notify: boolean; forDeliveryId?: string | null },
  actorId: string | null,
  deps: CalendarDeps,
  now = Date.now(),
): Promise<ComplimentaryResult> {
  const note = input.note.trim();
  if (!note) throw new ValidationError("Add a reason for the complimentary tiffin");
  if (note.length > NOTE_MAX) throw new ValidationError(`Keep the reason under ${NOTE_MAX} characters`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new ValidationError("Pick a delivery date");
  const [pre] = await db.all<{ id: string }>(sql`SELECT id FROM orders WHERE id = ${orderId}`);
  if (!pre) throw new ValidationError("Order not found");

  return withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) throw new ValidationError("Order not found");
    const order = cal.order;
    if (isQuantityOrder(order)) throw new ValidationError("Free extra tiffins aren't available on meal plans");
    const blocked = complimentaryBlocker(order.status, await deps.paymentStatuses(order));
    if (blocked) throw new ValidationError(blocked);

    const settings = await deps.settings(order);
    const day = weekdayKey(parseIsoDateUtc(input.date)) as DayOfWeek;
    const size = await deps.mealSize(order);
    const allowedErr = allowedDaysError([day], size.allowedDays);
    if (allowedErr) throw new ValidationError(allowedErr);
    if (!(await deps.planDays(order, { trial: "sendDays", weekdaysOnly: true })).has(day)) throw new ValidationError("Pick one of this plan's delivery days");
    const cutoffAt = cutoffAtFor(input.date, settings);
    if (isCutoffPassed(cutoffAt, now)) throw new ValidationError("That day's cutoff has passed. Pick a later day.");
    assertNotHoliday(cal, input.date);
    dropVoidRows(cal, [input.date]);
    if (cal.byDate(input.date)) throw new ValidationError("This plan already has a delivery that day. Pick another day.");
    if (order.userId != null && (await deps.otherPlans(order)).onTrip(input.date)) {
      throw new ValidationError(`This customer has another plan running on ${input.date}. Give the tiffin on that plan instead.`);
    }

    let missed: { id: string; deliveryDate: string } | null = null;
    if (input.forDeliveryId) {
      const m = cal.get(input.forDeliveryId);
      if (!m) throw new ValidationError("That missed delivery isn't on this plan");
      if (m.status === "cancelled" || m.mergedIntoDeliveryId != null || m.deliveryDate > appTodayIso(settings.timezone, now)) throw new ValidationError("Pick a past delivery of this plan");
      if ([...cal.deliveries.values()].some((r) => r.complimentaryForDeliveryId === m.id)) throw new ValidationError(`${m.deliveryDate} already has a free tiffin for it`);
      missed = { id: m.id, deliveryDate: m.deliveryDate };
    }

    const units = Math.max(1, order.persons);
    const row = cal.insert({ deliveryDate: input.date, status: "scheduled", cutoffAt, tiffinUnits: units, coversDates: [input.date], complimentaryNote: note, complimentaryForDeliveryId: missed?.id ?? null });
    const reopened = order.status === "completed";
    cal.addComplimentary(units, reopened);
    cal.activity({ deliveryId: row.id, type: "complimentary_granted", createdBy: actorId, note: `Complimentary tiffin on ${input.date}${missed ? ` for missed ${missed.deliveryDate}` : ""}: ${note}` });
    if (reopened) cal.activity({ type: "status_change", fromStatus: "completed", toStatus: "active", note: "Reopened for a complimentary tiffin", createdBy: actorId });
    await cal.commit(still);
    const notice = input.notify && order.userId != null ? { recipientId: order.userId, date: input.date, reason: note, dedupeKey: `order_complimentary:${row.id}`, deploymentId: order.deploymentId } : null;
    return { deliveryId: row.id, reopened, notice };
  });
}

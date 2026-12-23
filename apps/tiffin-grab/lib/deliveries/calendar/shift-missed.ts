import { ValidationError, parseIsoDateUtc } from "@foundry/commons";
import { utcIso } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import { appTodayIso } from "@/lib/dates/today";
import { nextOpenPlanDay } from "@/lib/deliveries/next-open-day";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { cutoffAtFor } from "@/lib/settings/cutoff-hour";
import { Calendar } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { moveTrip } from "./moves";

/**
 * Runs when staff approve an e-transfer: trips whose date passed while payment was unconfirmed move to the next plan weekdays after
 * the current tail. Those days were never eaten, so a single-day trip becomes the target day's tiffin (that day's menu, old swaps left
 * behind). Past-dated trips are found by date, so a second run finds nothing. Returns the stops the caller removes from OptimoRoute.
 * One atomic commit: either every missed trip moved or none did.
 */
export async function shiftMissedDeliveries(db: Db, orderId: string, actorId: string | null, deps: CalendarDeps, now = Date.now()): Promise<SyncedStop[]> {
  return withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) return [];
    const order = cal.order;
    const settings = await deps.settings(order);
    const today = appTodayIso(settings.timezone, now);
    const missed = [...cal.deliveries.values()]
      .filter((r) => r.status === "scheduled" && r.mergedIntoDeliveryId == null && r.deliveryDate < today)
      .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
    if (missed.length === 0) return [];

    const weekdays = await deps.planDays(order, { trial: "sendDays", weekdaysOnly: true });
    const weekly = await deps.isWeekly(order);
    const env = await deps.moveEnv(order);
    const yesterday = parseIsoDateUtc(today);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const floor = utcIso(yesterday);

    const stops: SyncedStop[] = [];
    for (const row of missed) {
      const max = cal.tail();
      const target = await nextOpenPlanDay(max && max > floor ? max : floor, {
        days: weekdays,
        skip: (d) => cal.holiday(d) != null,
        maxPlanDays: 31,
        exhausted: "last",
      });
      if (!target) throw new ValidationError("Could not find a make-up slot within 30 days");

      const before = { ...row };
      cal.update(row.id, { status: "skipped" });
      // ponytail: a multi-day bundle (Mon+Tue, Fri+Sat+Sun) still keeps its old eating days, since moveTrip only relabels
      // single-day trips; spread a bundle over new days if one ever shifts.
      const moved = await moveTrip(cal, env, before, target, cutoffAtFor(target, settings), target, order.persons, true, weekly);
      cal.activity({ deliveryId: moved.id, type: "pool_scheduled", createdBy: actorId, note: `Missed ${row.deliveryDate} while payment was unconfirmed; moved to ${target}` });
      stops.push({ publicId: row.publicId, routeSyncedAt: row.routeSyncedAt });
    }
    await cal.commit(still);
    return stops;
  });
}

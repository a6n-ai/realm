import { ValidationError, parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { addDaysIso, daysBetween } from "@foundry/commons/util/dates";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { carryTripDateIso } from "@/lib/deliveries/schedule/carry-trip";
import { coveredDates, dateCounts, tiffinTotal } from "@/lib/deliveries/schedule/coverage";
import { allowedDaysError, planDaysError, planDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { humanDate, holdAwaitingReconcile } from "@/lib/deliveries/view";
import { moveLimitDate } from "@/lib/deliveries/view/move";
import { liveDeliveryDates } from "@/lib/deliveries/row-state.pure";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { ENDED, inOrderStatuses } from "@/lib/orders/status";
import { PartialWeeklyDropError, isWeeklyOption } from "@/lib/schedule/weekly";
import { cutoffAtFor } from "@/lib/settings/cutoff-hour";
import { Calendar, type DeliveryRow } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { ROUTE_RESET, assertNotHoliday, dropEmptiedCarrier, dropVoidRows, moveOneTiffin, moveTrip, retargetPicks } from "./moves";

type Done = { merged: boolean; carriedOn: string };
export type RescheduleResult = Done & {
  /** The stop OptimoRoute still holds for the old day: remove it after the commit. */
  oldStop: SyncedStop | null;
  /** Deliveries whose synced stop must be re-pushed after the commit. */
  refreshIds: string[];
};

type Opts = { sourceEatDate?: string | null; count?: number; note?: (carriedOn: string) => string; now?: number };

/** Lapsed from a pause AND no route stop: a day staff re-opened and routed, then held, still waits for the truck. */
export const isLapsedPause = (row: { status: string; deliveryDate: string; routeSyncedAt: number | null }, lapsed: ReadonlySet<string>): boolean =>
  row.status === "skipped" && row.routeSyncedAt == null && lapsed.has(row.deliveryDate);

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Reschedule moves ONE eating day's tiffin, never a whole bundle. The customer picks the day they want to EAT it; it snaps to its
 * carrying trip (nearest earlier-or-equal plan weekday, weekends ride Friday) and from then on IS that day's tiffin: that day's menu,
 * that day's meal picks. A trip may carry at most 3 tiffins. Never writes a Saturday/Sunday delivery row.
 *
 * A tiffin can move any number of times while its trip is open: a second move re-targets the first one's delivery_moves row instead
 * of chaining a new one, so the ledger reads "original day -> where it is eaten now", and moving it back home erases the move.
 *
 * All of it is decided on the in-memory calendar under the order lock and written as one atomic batch: a refused move writes nothing.
 */
export async function rescheduleDelivery(db: Db, deliveryId: string, eatingDateIso: string, actorId: string | null, deps: CalendarDeps, opts: Opts = {}): Promise<RescheduleResult> {
  const { sourceEatDate = null, count = 1, note, now = Date.now() } = opts;
  if (!Number.isInteger(count) || count < 1) throw new ValidationError("Pick how many tiffins to move.");
  if (!ISO.test(eatingDateIso)) throw new ValidationError("Reschedule date must be ISO YYYY-MM-DD");
  if (sourceEatDate != null && !ISO.test(sourceEatDate)) throw new ValidationError("Source date must be ISO YYYY-MM-DD");

  const [pre] = await db.all<{ order_id: string }>(sql`SELECT order_id FROM deliveries WHERE id = ${deliveryId}`);
  if (!pre) throw new ValidationError("Delivery not found");

  return withOrderLock(pre.order_id, async (still) => {
    const cal = await Calendar.load(db, pre.order_id, now);
    if (!cal) throw new ValidationError("Delivery not found");
    cal.source = deps.source ?? null;
    let oldStop: SyncedStop | null = null;
    const refreshIds: string[] = [];

    const moveOnce = async (): Promise<Done & { deliveryId: string }> => {
      if (cal.order.trialLength != null) throw new ValidationError("A trial can only have its dishes edited.");
      // A paused day past its cutoff is a hold by now; convert it before reading the row.
      cal.lapsePaused(now);
      const live = cal.get(deliveryId);
      if (!live) throw new ValidationError("Delivery not found");
      const row: DeliveryRow = { ...live };
      if (row.status === "paused" && row.holidayId != null) throw new ValidationError("The kitchen is closed that day. This tiffin goes on another day.");
      // A make-up that is still going out can move again. A held or paused one moves ITSELF to the new day: it never spawns a make-up of its own.
      const heldMakeup = (row.status === "skipped" || row.status === "paused") && row.makeupForDeliveryId != null;
      if (row.status !== "scheduled" && !heldMakeup && row.makeupForDeliveryId !== null) throw new ValidationError("A make-up delivery cannot be skipped or paused");
      if (heldMakeup && row.pooledAt != null) throw new ValidationError("This tiffin is already back in the plan's pool.");
      if (!["scheduled", "skipped", "paused"].includes(row.status)) throw new ValidationError(`Cannot reschedule a ${row.status} delivery`);
      if (row.status === "scheduled" && isCutoffPassed(row.cutoffAt, now)) throw new ValidationError("This delivery is locked — its cutoff has passed");

      const order = cal.order;
      const settings = await deps.settings(order);
      const { timezone } = settings;
      const awaitingReconcile = row.status === "skipped" && holdAwaitingReconcile(
        { cutoffAt: row.cutoffAt, date: row.deliveryDate, optimoCompletionStatus: row.optimoCompletionStatus, lapsedPause: isLapsedPause(row, cal.lapsedPause) },
        now,
        timezone,
      );
      if (awaitingReconcile) throw new ValidationError(`This tiffin is on hold. Release it to a new day after midnight, once ${humanDate(row.deliveryDate)}'s deliveries are reconciled.`);
      if (!order || inOrderStatuses(ENDED, order.status)) throw new ValidationError("This subscription can no longer be rescheduled");

      const freq = await deps.freq(order);
      // Trip weekdays never include sat/sun (weekend food rides Friday) unless the option's only delivery day is a weekend day.
      const deliveryWeekdays = planDeliveryDays(order, freq, { weekdaysOnly: true });
      const meals = isQuantityOrder(order);
      const carriedOn = carryTripDateIso(eatingDateIso, deliveryWeekdays);
      // Meals have no eating days to ride an earlier truck: the target is a delivery day.
      if (!carriedOn || (meals && carriedOn !== eatingDateIso)) throw new ValidationError("That day isn't on your plan");
      const size = await deps.mealSize(order);
      const eatErr = meals ? null : planDaysError({ eatingDays: [weekdayKey(parseIsoDateUtc(eatingDateIso)) as DayOfWeek], servesWeekends: size.servesWeekends, allowed: size.allowedDays, trial: false });
      const daysErr = eatErr ?? allowedDaysError([weekdayKey(parseIsoDateUtc(carriedOn)) as DayOfWeek], size.allowedDays);
      if (daysErr) throw new ValidationError(daysErr);

      if (carriedOn < appTodayIso(timezone, now)) throw new ValidationError("Reschedule date cannot be in the past");
      const newCutoff = cutoffAtFor(carriedOn, settings);
      if (isCutoffPassed(newCutoff, now)) throw new ValidationError("That day's cutoff has already passed");
      // Plans never overlap: a day another live plan of this customer delivers on is not a move target.
      const other = order.userId == null ? null : (await deps.otherPlans(order)).onTrip(carriedOn);
      if (other) throw new ValidationError(`Your ${other < order.startDate ? "earlier plan" : "renewal"} already delivers on ${humanDate(carriedOn)}. Pick another day.`);

      const handed = [...cal.deliveries.values()].some((r) => r.makeupForDeliveryId === row.id || r.holidayExtraForDeliveryId === row.id);
      if (handed || row.mergedIntoDeliveryId) throw new ValidationError("This delivery has already been rescheduled");
      const env = await deps.moveEnv(order);
      if (count > env.maxTiffinsPerTrip) throw new ValidationError("Pick how many tiffins to move.");
      // The same limit the Move picker stops at: the window past the plan's last delivery, counted without the trip that is moving.
      const liveDates = liveDeliveryDates([...cal.deliveries.values()]);
      const limit = moveLimitDate({ lastDeliveryDate: liveDates.last, priorDeliveryDate: liveDates.prior, moveWindowDays: env.moveWindowDays, deliveryWeekdays }, row.deliveryDate, appTodayIso(timezone, now));
      if (eatingDateIso > limit) throw new ValidationError(`A tiffin can be moved up to ${humanDate(limit)}.`);

      if (meals || isWeeklyOption(freq)) {
        if (count !== 1 || (sourceEatDate != null && sourceEatDate !== row.deliveryDate)) throw new PartialWeeklyDropError(meals ? "A meal delivery moves as a whole." : "A weekly drop moves as a whole.");
        if (carriedOn === row.deliveryDate) throw new ValidationError("This delivery isn't going out. Pick another day.");
        const shift = daysBetween(row.deliveryDate, carriedOn);
        if (heldMakeup) {
          // Like a non-weekly held make-up, the row itself moves: no make-up of a make-up.
          assertNotHoliday(cal, carriedOn);
          dropVoidRows(cal, [carriedOn]);
          const taken = cal.byDate(carriedOn);
          // Meals may combine onto a delivery already going out there; that path is the move below.
          if (taken && !meals) throw new ValidationError("You already have a delivery on that day");
          if (!taken) {
            cal.update(row.id, { status: "scheduled", deliveryDate: carriedOn, cutoffAt: newCutoff, coversDates: meals ? null : coveredDates(row).map((d) => addDaysIso(d, shift)), ...ROUTE_RESET });
            const extras = cal.extraDates(row.id);
            if (extras.length) cal.setExtras(row.id, extras.map((d) => addDaysIso(d, shift)));
            if (meals) await retargetPicks(cal, env, row.id, carriedOn);
            cal.activity({ deliveryId: row.id, type: "note", note: `Moved the drop to ${carriedOn}`, createdBy: actorId });
            return { merged: false, carriedOn, deliveryId: row.id };
          }
        }
        if (row.status === "scheduled") {
          cal.update(row.id, { status: "skipped" });
          oldStop = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
        }
        const movedDrop = await moveTrip(cal, env, row, carriedOn, newCutoff, null, order.persons, true, true);
        for (const d of coveredDates(row)) cal.insertMove({ fromDeliveryId: row.id, toDeliveryId: movedDrop.id, fromEatDate: d, toEatDate: addDaysIso(d, shift), organizationId: row.organizationId });
        if (movedDrop.merged) refreshIds.push(movedDrop.id);
        cal.activity({ deliveryId: row.id, type: row.status === "scheduled" ? "skipped" : "note", note: `Moved the drop to ${carriedOn}`, createdBy: actorId });
        cal.activity({ deliveryId: movedDrop.id, type: "pool_scheduled", note: `Drop of ${row.deliveryDate}, now delivered ${carriedOn}`, createdBy: actorId });
        return { merged: movedDrop.merged, carriedOn, deliveryId: row.id };
      }

      const own = coveredDates(row);
      // No source given: the trip's own day, or its only day when it no longer carries its own.
      const fromEat = sourceEatDate ?? (own.includes(row.deliveryDate) ? row.deliveryDate : own.length === 1 ? own[0]! : null);
      if (!fromEat) throw new ValidationError("Pick which day's tiffin to move.");
      const counts = dateCounts(row, cal.extraDates(row.id));
      if (!counts.has(fromEat)) throw new ValidationError("That day isn't part of this trip anymore.");
      if (fromEat === eatingDateIso) throw new ValidationError("Pick a different day");
      const arrivals = cal.arrivals(row.id, fromEat);
      // The day's own tiffin leaves first; once only moved-in ones are left, the latest arrival moves on.
      const arrival = counts.get(fromEat)! > arrivals.length ? null : arrivals.at(-1) ?? null;

      const whole = tiffinTotal(counts) === 1;
      const departed = cal.movesFrom(row.id).some((m) => m.toDeliveryId !== row.id);
      // A trip that exists only for a moved tiffin relocates: no skipped row, no make-up of a make-up. One whose own tiffin left
      // earlier stays put, so that day keeps reading "Moved to".
      const relocate = whole && carriedOn !== row.deliveryDate && !departed
        && (heldMakeup || (row.status === "scheduled" && (arrival != null || row.makeupForDeliveryId != null)));
      let moved: { id: string; merged: boolean };
      if (whole) {
        if (relocate) {
          // Back to scheduled first, so the row relocates exactly like a make-up that is still going out.
          if (heldMakeup) cal.update(row.id, { status: "scheduled" });
          moved = moveOneTiffin(cal, row, fromEat, eatingDateIso, carriedOn, newCutoff, order.persons, env.maxTiffinsPerTrip);
          oldStop = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
        } else if (carriedOn === row.deliveryDate && row.status === "scheduled") {
          // Same truck, other eat day (Fri's only tiffin eaten Sat instead): relabel in place.
          moved = moveOneTiffin(cal, row, fromEat, eatingDateIso, carriedOn, newCutoff, order.persons, env.maxTiffinsPerTrip);
        } else {
          if (carriedOn === row.deliveryDate) throw new ValidationError("This delivery isn't going out. Pick another day.");
          if (row.status === "scheduled") {
            cal.update(row.id, { status: "skipped" });
            oldStop = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
          }
          moved = await moveTrip(cal, env, row, carriedOn, newCutoff, eatingDateIso, order.persons);
        }
      } else {
        moved = moveOneTiffin(cal, row, fromEat, eatingDateIso, carriedOn, newCutoff, order.persons, env.maxTiffinsPerTrip);
      }
      // Re-push every synced stop whose tiffins changed: the source if it keeps delivering, the target on a merge.
      if (row.status === "scheduled" && (!whole || moved.id === row.id)) refreshIds.push(row.id);
      if (moved.merged && moved.id !== row.id) refreshIds.push(moved.id);

      if (!arrival) {
        cal.insertMove({ fromDeliveryId: row.id, toDeliveryId: moved.id, fromEatDate: fromEat, toEatDate: eatingDateIso, organizationId: row.organizationId });
      } else if (arrival.fromDeliveryId === moved.id && arrival.fromEatDate === eatingDateIso) {
        cal.deleteMove(arrival.id);
      } else {
        cal.updateMove(arrival.id, { toDeliveryId: moved.id, toEatDate: eatingDateIso });
      }
      let dropped = false;
      if (moved.id !== row.id) {
        // The original whose only tiffin had merged onto this trip follows it to the new one.
        if (arrival?.fromDeliveryId != null && arrival.fromDeliveryId !== moved.id) {
          const origin = cal.get(arrival.fromDeliveryId);
          const originOwn = origin ? coveredDates(origin) : [];
          if (origin?.mergedIntoDeliveryId === row.id && originOwn.length === 1 && originOwn[0] === arrival.fromEatDate) cal.update(origin.id, { mergedIntoDeliveryId: moved.id });
        }
        if (relocate) dropped = dropEmptiedCarrier(cal, row, moved.id);
      }
      const where = carriedOn === eatingDateIso ? carriedOn : `${eatingDateIso} (rides ${carriedOn})`;
      if (moved.id === row.id) {
        cal.activity({ deliveryId: row.id, type: "note", createdBy: actorId, note: carriedOn === row.deliveryDate ? `Moved ${fromEat}'s tiffin to ${eatingDateIso} on the same delivery` : `Moved ${fromEat}'s tiffin again, to ${where}` });
      } else {
        cal.activity({ deliveryId: dropped ? null : row.id, type: whole && row.status === "scheduled" && !relocate ? "skipped" : "note", createdBy: actorId, note: `Moved ${fromEat}'s tiffin to ${where}${moved.merged ? " (merged)" : ""}` });
        cal.activity({ deliveryId: moved.id, type: "pool_scheduled", createdBy: actorId, note: `${fromEat}'s tiffin from ${row.deliveryDate}, now eaten ${eatingDateIso}` });
      }
      return { merged: moved.merged, carriedOn, deliveryId: row.id };
    };

    let last = await moveOnce();
    for (let i = 1; i < count; i++) last = await moveOnce();
    if (note) cal.activity({ deliveryId: last.deliveryId, type: "note", note: note(last.carriedOn), createdBy: actorId });
    await cal.commit(still);
    return { merged: last.merged, carriedOn: last.carriedOn, oldStop, refreshIds };
  });
}

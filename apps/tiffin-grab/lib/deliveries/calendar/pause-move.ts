import { zonedDateIso } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { nextOpenPlanDay } from "@/lib/deliveries/next-open-day";
import { carryTripDateIso } from "@/lib/deliveries/schedule/carry-trip";
import { coveredDates, dateCounts } from "@/lib/deliveries/schedule/coverage";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { cutoffAtFor } from "@/lib/settings/cutoff-hour";
import { Calendar } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { isLapsedPause, rescheduleDelivery } from "./reschedule";

const log = createLogger("pause-auto-move");

/**
 * First plan eating day after `tail` (the last day the plan already eats) whose carrying trip is still ahead of its cutoff and not blocked
 * (a holiday, or a day another live plan of the customer already has). Days follow the plan's own eating pattern, one tiffin per day, and each
 * rides the trip that normally carries it, so a three-trip week stays three trips. A renewal that starts right after the plan leaves no gap,
 * so the day lands after the renewal ends.
 */
export async function nextEndOfPlanDate(
  tail: string,
  eatingDays: ReadonlySet<string>,
  tripFor: (eat: string) => string | null,
  isOpen: (trip: string) => boolean,
  isBlocked: (eat: string, trip: string) => Promise<boolean>,
): Promise<string | null> {
  return nextOpenPlanDay(tail, {
    days: eatingDays,
    maxCalendarDays: 400,
    skip: async (eat) => {
      const trip = tripFor(eat);
      return !trip || !isOpen(trip) || (await isBlocked(eat, trip));
    },
  });
}

/** The end-of-plan day for one more tiffin, read from the order as it is now. The move itself re-checks everything under the lock. */
async function endOfPlanDate(db: Db, orderId: string, deps: CalendarDeps, now: number): Promise<string | null> {
  const cal = await Calendar.load(db, orderId, now);
  if (!cal) return null;
  const order = cal.order;
  const settings = await deps.settings(order);
  const today = zonedDateIso(now, settings.timezone);
  const deliveryDays = await deps.planDays(order);
  // A legacy plan without eating_days eats on its delivery days (weekend add-ons included).
  const eating = new Set<string>(order.eatingDays?.length ? order.eatingDays : deliveryDays);
  // Weekend food rides Friday: a trip is always a weekday.
  const trips = [...(await deps.planDays(order, { weekdaysOnly: true }))] as DayOfWeek[];
  const own = [...cal.deliveries.values()].filter((r) => (r.status === "scheduled" || r.status === "paused") && r.mergedIntoDeliveryId == null).flatMap(coveredDates);
  const last = own.reduce((m, d) => (d > m ? d : m), today);
  const others = order.userId == null ? null : await deps.otherPlans(order);
  return nextEndOfPlanDate(
    last,
    eating,
    (eat) => carryTripDateIso(eat, trips),
    (trip) => trip >= today && !isCutoffPassed(cutoffAtFor(trip, settings), now),
    async (eat, trip) => others?.onTrip(trip) != null || others?.onEat(eat) === true || cal.holiday(trip) != null || cal.holiday(eat) != null,
  );
}

const movedToEndNote = (eat: string, target: string, carriedOn: string) =>
  `Paused ${eat} moved to ${target}${carriedOn === target ? "" : ` (rides ${carriedOn})`}, the end of the plan`;

export type MoveToEndResult = { moved: number; oldStops: SyncedStop[]; refreshIds: string[] };

/**
 * With the switch on, every paused day that reached its cutoff (a lapsed pause, still holding its tiffin) moves to the end of the plan, one
 * tiffin at a time, through the same reschedule the customer's Move uses. A day that cannot move stays a hold, which Move still offers. Never throws.
 */
export async function moveLapsedPausesToEnd(db: Db, orderId: string, deps: CalendarDeps, now = Date.now()): Promise<MoveToEndResult> {
  const out: MoveToEndResult = { moved: 0, oldStops: [], refreshIds: [] };
  try {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) return out;
    const held = [...cal.deliveries.values()]
      .filter((r) => r.status === "skipped" && r.holidayId == null && !cal.movedAway(r.id) && isLapsedPause(r, cal.lapsedPause))
      .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
    if (held.length === 0) return out;
    const weekly = await deps.isWeekly(cal.order);
    for (const row of held) {
      try {
        // A weekly drop moves whole, once; elsewhere two tiffins on one day go to two eating days.
        const perDay: [string | null, number][] = weekly ? [[null, 1]] : [...dateCounts(row, cal.extraDates(row.id))];
        for (const [eat, n] of perDay) {
          for (let i = 0; i < n; i++) {
            const target = await endOfPlanDate(db, orderId, deps, now);
            if (!target) return out;
            const r = await rescheduleDelivery(db, row.id, target, null, deps, { sourceEatDate: eat, count: 1, now, note: (carriedOn) => movedToEndNote(eat ?? row.deliveryDate, target, carriedOn) });
            out.moved++;
            if (r.oldStop) out.oldStops.push(r.oldStop);
            out.refreshIds.push(...r.refreshIds);
          }
        }
      } catch (err) {
        // This day stays a hold the customer can Move; the rest still go.
        log.error({ err, orderId, deliveryId: row.id }, "move lapsed pause to end failed");
      }
    }
  } catch (err) {
    log.error({ err, orderId }, "move lapsed pauses to end failed");
  }
  return out;
}

/**
 * Some eating days of a trip paused while the rest of the truck still goes out (Sat off a Fri + Sat + Sun trip): each of those tiffins goes to
 * the end of the plan now, where a whole paused day ends up at its cutoff. One reschedule per tiffin, each its own commit, so one that cannot
 * move stays on the trip and comes back in `failed`.
 */
export async function movePausedTiffinsToEnd(
  db: Db,
  orderId: string,
  tiffins: { deliveryId: string; eat: string }[],
  actorId: string | null,
  deps: CalendarDeps,
  now = Date.now(),
): Promise<{ moved: string[]; failed: string[]; oldStops: SyncedStop[]; refreshIds: string[] }> {
  const out = { moved: [] as string[], failed: [] as string[], oldStops: [] as SyncedStop[], refreshIds: [] as string[] };
  for (const t of tiffins) {
    try {
      const target = await endOfPlanDate(db, orderId, deps, now);
      if (!target) throw new Error("no end-of-plan day");
      const r = await rescheduleDelivery(db, t.deliveryId, target, actorId, deps, { sourceEatDate: t.eat, count: 1, now, note: (carriedOn) => movedToEndNote(t.eat, target, carriedOn) });
      out.moved.push(t.eat);
      if (r.oldStop) out.oldStops.push(r.oldStop);
      out.refreshIds.push(...r.refreshIds);
    } catch (err) {
      log.error({ err, orderId, eat: t.eat }, "move paused tiffin to end failed");
      out.failed.push(t.eat);
    }
  }
  return out;
}

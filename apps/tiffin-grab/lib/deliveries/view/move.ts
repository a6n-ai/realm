import { isCutoffPassed } from "@/lib/dates/cutoff";
import { cutoffMsFor, parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { combinedCapError, countsToCoverage, dateCounts, mergeBlockReason, mergeCoverage, shiftTiffin, tiffinTotal } from "@/lib/deliveries/schedule/coverage";
import { carryTripDateIso } from "@/lib/deliveries/schedule/carry-trip";
import { NO_WEEKEND_DISH, dayAllowed, onlyOnMessage, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { planDaysAfter } from "@/lib/deliveries/next-open-day";
import { isWeeklyOption } from "@/lib/schedule/weekly";
import { humanDate, type CalendarDayInput, type PlanContext, type Trip } from "./index";
import { daysBetween, utcIso } from "@foundry/commons/util/dates";


/** First plan delivery weekday after the plan's last delivery: where "Move to end" sends a tiffin. */
export function planEndDate(ctx: Pick<PlanContext, "lastDeliveryDate" | "deliveryWeekdays">): string | null {
  if (!ctx.lastDeliveryDate) return null;
  return planDaysAfter(ctx.lastDeliveryDate, new Set(ctx.deliveryWeekdays), 7).next().value ?? null;
}

/** Move goes up to the plan's last delivery plus a week of slack (always reaching planEndDate); 28 days when the plan has no end (legacy) or the maths ends up negative/tiny. */
function defaultHorizon(ctx: PlanContext, today: string): number {
  if (!ctx.lastDeliveryDate) return 28;
  const end = planEndDate(ctx);
  return Math.max(daysBetween(today, ctx.lastDeliveryDate) + 7, end ? daysBetween(today, end) + 1 : 0, 7);
}

export type MoveOption = {
  date: string;
  disabledReason?: string;
  /** Set when a scheduled trip already sits on this day: moving here combines the two. */
  merge: { units: number; covers: string[] } | null;
  /** Delivery day that carries this eating day: weekends and off-pattern days snap to the earlier trip. */
  carriedOn: string;
};

/** Tiffins per eating day on a trip: covers once each, plus one per extra. */
export function tripCounts(trip: Pick<Trip, "coversDates" | "extraDates">): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of [...trip.coversDates, ...(trip.extraDates ?? [])]) m.set(c, (m.get(c) ?? 0) + 1);
  return m;
}

/**
 * Mirrors rescheduleDelivery: `qty` of ONE eating day's tiffins move. The customer picks the day they
 * want to EAT them; it becomes that day's tiffin (that day's menu) and rides the carrying trip
 * (nearest plan weekday on or before it, so weekends ride Friday) — possibly this same trip.
 * Every check (past, cutoff, held target, 3-tiffin cap) runs on the carrying trip. The server
 * stays authoritative.
 */
export function moveOptions(trip: Trip, days: Pick<CalendarDayInput, "date" | "status" | "units" | "covers" | "extras" | "emptied">[], now: number, ctx: PlanContext, today: string, horizon?: number, sourceDate: string = trip.date, qty = 1): MoveOption[] {
  // An emptied row (all its tiffins moved away) is a free day again: the server revives it.
  const byDate = new Map(days.filter((d) => !d.emptied).map((d) => [d.date, d]));
  const weekdays = ctx.deliveryWeekdays as DayOfWeek[];
  // A meal delivery moves whole onto a delivery weekday, and may combine up to its weekly cap.
  const meals = ctx.quantity;
  // A weekly drop moves whole: no merging onto another drop, no single-meal move.
  const weekly = !meals && isWeeklyOption({ weekdays });
  const out: MoveOption[] = [];
  // A plan that hasn't started yet offers dates from its own start; an active plan starts from today.
  const rangeStart = ctx.startDate && ctx.startDate > today ? ctx.startDate : today;
  const span = horizon ?? defaultHorizon(ctx, rangeStart);
  const cursor = parseIsoDateUtc(rangeStart);
  const counts = tripCounts(trip);
  const perTiffin = trip.units / Math.max(1, tiffinTotal(counts));
  for (let i = 0; i < span; i++, cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = utcIso(cursor);
    const carriedOn = meals ? (weekdays.includes(weekdayKey(cursor) as DayOfWeek) ? date : null) : carryTripDateIso(date, weekdays);
    if (!carriedOn) continue;
    const target = byDate.get(carriedOn);
    let disabledReason: string | undefined;
    let merge: MoveOption["merge"] = null;
    if (date === sourceDate) disabledReason = "This is the day you're moving from.";
    else if (ctx.holidays?.[carriedOn]) disabledReason = `Kitchen is closed on ${humanDate(carriedOn)}: ${ctx.holidays[carriedOn]}.`;
    else if (ctx.otherPlanDays?.[carriedOn]) disabledReason = `Your ${ctx.otherPlanDays[carriedOn]} already delivers on ${humanDate(carriedOn)}. Pick another day.`;
    else if (!meals && ctx.servesWeekends === false && (weekdayKey(cursor) === "sat" || weekdayKey(cursor) === "sun")) disabledReason = `${NO_WEEKEND_DISH}.`;
    else if (ctx.mealDays?.length && !dayAllowed(weekdayKey(cursor) as DayOfWeek, ctx.mealDays)) disabledReason = `${onlyOnMessage(ctx.mealDays)}.`;
    else if (carriedOn < today || isCutoffPassed(cutoffMsFor(carriedOn, ctx.cutoffHour, ctx.timezone), now)) disabledReason = `${humanDate(carriedOn)} is already closed for changes.`;
    else if (weekly && carriedOn === trip.date) disabledReason = "A weekly drop moves as a whole. Pick another delivery day.";
    else if (carriedOn === trip.date) {
      if (trip.status !== "upcoming") disabledReason = "This delivery isn't going out. Pick another day.";
      else {
        let shifted = counts;
        for (let n = 0; n < qty; n++) shifted = shiftTiffin(shifted, sourceDate, date);
        merge = { units: trip.units, covers: countsToCoverage(shifted).covers };
      }
    }
    else if (target && target.status !== "scheduled") disabledReason = `${humanDate(carriedOn)}'s delivery isn't going out. Pick another day.`;
    if (weekly && target?.status === "scheduled" && carriedOn !== trip.date) disabledReason ??= "A weekly drop can't be combined with another delivery.";
    else if (meals && target?.status === "scheduled" && carriedOn !== trip.date) {
      const units = (target.units ?? 0) + trip.units;
      disabledReason ??= (meals.maxWeeks == null ? null : combinedCapError(units, meals.weeklyUnits, meals.maxWeeks)) ?? undefined;
      merge = { units, covers: [carriedOn] };
    }
    else if (target?.status === "scheduled" && carriedOn !== trip.date) {
      const incoming = new Map([[date, qty]]);
      disabledReason ??= mergeBlockReason(dateCounts({ deliveryDate: carriedOn, coversDates: target.covers ?? null }, target.extras), incoming) ?? undefined;
      merge = { units: (target.units ?? 1) + tiffinTotal(incoming) * perTiffin, covers: mergeCoverage([...incoming.keys()], target.covers ?? [carriedOn]) };
    }
    out.push({ date, disabledReason, merge, carriedOn });
  }
  return out;
}

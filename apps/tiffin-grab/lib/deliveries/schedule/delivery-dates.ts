import { parseIsoDateUtc, weekdayKey, zonedDateIso } from "@foundry/commons";
import { addDaysIso, utcIso } from "@foundry/commons/util/dates";
import type { PlanType } from "@/db/schema/enums";
import { dateInWeek, weekStartFor } from "@/lib/menu/week";
import { planWeek, WEEK_DAYS, type DayOfWeek } from "./delivery-days";

export type DeliveryDate = { dateIso: string; dayOfWeek: DayOfWeek; weekStartIso: string };

// First durationWeeks × deliveryDays.length delivery dates on/after startDate.
// A row factory: produces the exact date set materialized into `deliveries` rows.
export function subscriptionDeliveryDates(input: {
  startDate: string;
  durationWeeks: number;
  deliveryDays: DayOfWeek[];
  planType?: PlanType;
}): DeliveryDate[] {
  const want = new Set(input.deliveryDays);
  const total = input.durationWeeks * input.deliveryDays.length;
  const out: DeliveryDate[] = [];
  const d = parseIsoDateUtc(input.startDate);
  for (let guard = 0; out.length < total && guard < total * 7 + 400; guard++) {
    const dow = weekdayKey(d);
    const dateIso = utcIso(d);
    if (want.has(dow)) {
      out.push({ dateIso, dayOfWeek: dow, weekStartIso: weekStartFor(dateIso, input.planType) });
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export type DatedTrip = { dateIso: string; day: DayOfWeek; units: number; days: DayOfWeek[] };

/** Every delivery a subscription will get, from the same walk materializeDeliveries runs.
 * `shifted` is true when the start week's earlier delivery days are skipped and land after the last full week. */
export function subscriptionTrips(input: {
  startDate: string;
  durationWeeks: number;
  deliveryDays: DayOfWeek[];
  eatingDays: DayOfWeek[];
  planType?: PlanType;
}): { trips: DatedTrip[]; shifted: boolean } | null {
  const week = planWeek(input.deliveryDays, input.eatingDays);
  if (!week?.length || input.durationWeeks < 1) return null;
  const byDay = new Map(week.map((t) => [t.day, t]));
  const dates = subscriptionDeliveryDates({ startDate: input.startDate, durationWeeks: input.durationWeeks, deliveryDays: week.map((t) => t.day), planType: input.planType });
  if (!dates.length) return null;
  const weekStart = weekStartFor(input.startDate, input.planType);
  const shifted = week.some((t) => dateInWeek(weekStart, t.day) < input.startDate);
  return { trips: dates.map((d) => ({ dateIso: d.dateIso, ...byDay.get(d.dayOfWeek)! })), shifted };
}

/** A once-a-week drop that carries days past Sunday (Sunday's brings Mon-Fri): its week reads from the drop, not from Monday. */
export const carriesPastSunday = (t: { day: DayOfWeek; days: DayOfWeek[] }): boolean => t.days.some((d) => WEEK_DAYS.indexOf(d) < WEEK_DAYS.indexOf(t.day));

/** Trips grouped into their menu weeks, in order. */
export function tripsByWeek(trips: DatedTrip[], planType?: PlanType): { weekStart: string; trips: DatedTrip[] }[] {
  const weeks = new Map<string, DatedTrip[]>();
  for (const t of trips) {
    const key = weekStartFor(t.dateIso, planType);
    weeks.set(key, [...(weeks.get(key) ?? []), t]);
  }
  return [...weeks].map(([weekStart, trips]) => ({ weekStart, trips }));
}

/** The weeks an order preview pages through: menu weeks, except a drop that carries past Sunday starts its own. */
export function previewWeeks(trips: DatedTrip[], planType?: PlanType): { weekStart: string; trips: DatedTrip[] }[] {
  return trips.some(carriesPastSunday) ? trips.map((t) => ({ weekStart: t.dateIso, trips: [t] })) : tripsByWeek(trips, planType);
}

// Start of the menu week containing `nowMs`, in app-settings `timezone`.
// Menu weeks are stored by this start — meal matching must use the same key.
export function thisWeekStartIso(nowMs: number, timezone: string, planType?: PlanType): string {
  return weekStartFor(zonedDateIso(nowMs, timezone), planType);
}

// The start of the week AFTER the current week, in `timezone`.
export function comingWeekStartIso(nowMs: number, timezone: string, planType?: PlanType): string {
  return addDaysIso(thisWeekStartIso(nowMs, timezone, planType), 7);
}

export type HolidayClosure = { dateIso: string; name: string; movedTo: string | null };

/**
 * The same walk applyHolidaysToOrder runs at checkout: a trip on a holiday is closed, and one
 * ordinary trip with its units is added on the next plan weekday after the plan's last trip that
 * is free and not a holiday. `movedTo` is null when no day is free within 120 days.
 */
export function placeHolidays(trips: DatedTrip[], holidays: Record<string, string> | undefined): { trips: DatedTrip[]; closures: HolidayClosure[] } {
  const closed = holidays ? trips.filter((t) => holidays[t.dateIso]) : [];
  if (!holidays || !closed.length) return { trips, closures: [] };
  const weekdays = new Set(trips.map((t) => t.day));
  const taken = new Set(trips.map((t) => t.dateIso));
  let tail = trips.reduce((m, t) => (t.dateIso > m ? t.dateIso : m), "");
  const kept = trips.filter((t) => !holidays[t.dateIso]);
  const added: DatedTrip[] = [];
  const closures = closed.map((t): HolidayClosure => {
    let movedTo: string | null = null;
    for (let i = 1, d = addDaysIso(tail, 1); i <= 120; i++, d = addDaysIso(d, 1)) {
      const day = weekdayKey(parseIsoDateUtc(d));
      if (!weekdays.has(day) || taken.has(d) || holidays[d]) continue;
      movedTo = d;
      taken.add(d);
      tail = d;
      added.push({ dateIso: d, day, units: t.units, days: [day] });
      break;
    }
    return { dateIso: t.dateIso, name: holidays[t.dateIso]!, movedTo };
  });
  return { trips: [...kept, ...added].sort((a, b) => a.dateIso.localeCompare(b.dateIso)), closures };
}

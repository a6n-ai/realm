import { parseIsoDateUtc, weekdayKey, zonedDateIso } from "@foundry/commons";
import { addDaysIso, utcIso } from "@foundry/commons/util/dates";
import type { PlanType } from "@/db/schema/enums";
import { dateInWeek, weekStartFor } from "@/lib/menu/week";
import { planWeek, type DayOfWeek } from "./delivery-days";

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

/** Trips grouped into their menu weeks (Mon–Sun, or Sun–Sat for `healthy`), in order. */
export function tripsByWeek(trips: DatedTrip[], planType?: PlanType): { weekStart: string; trips: DatedTrip[] }[] {
  const weeks = new Map<string, DatedTrip[]>();
  for (const t of trips) {
    const key = weekStartFor(t.dateIso, planType);
    weeks.set(key, [...(weeks.get(key) ?? []), t]);
  }
  return [...weeks].map(([weekStart, trips]) => ({ weekStart, trips }));
}

// Start (Monday, or Sunday for `healthy`) of the calendar week containing `nowMs`, in app-settings `timezone`.
// Menu weeks are stored by this start — meal matching must use the same key.
export function thisWeekStartIso(nowMs: number, timezone: string, planType?: PlanType): string {
  return weekStartFor(zonedDateIso(nowMs, timezone), planType);
}

// The start of the week AFTER the current week, in `timezone`.
export function comingWeekStartIso(nowMs: number, timezone: string, planType?: PlanType): string {
  return addDaysIso(thisWeekStartIso(nowMs, timezone, planType), 7);
}

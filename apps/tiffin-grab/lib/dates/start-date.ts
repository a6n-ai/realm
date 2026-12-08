import { isCutoffPassed } from "@/lib/dates/cutoff";
import { cutoffMsFor, parseIsoDateUtc, weekdayKey, ValidationError, zonedDateIso } from "@foundry/commons";
import { addDaysIso, utcIso } from "@foundry/commons/util/dates";
import { orderDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";

/**
 * The day start-date rules count from, as UTC midnight: today's calendar date in the
 * app timezone (not UTC's, which is already tomorrow on a Toronto evening), or
 * tomorrow once the app-settings cutoff hour has passed. Tomorrow's tiffins close at
 * that hour, so a plan ordered after it can start the day after at the earliest.
 */
export function appToday(timezone = "America/Toronto", cutoffHour?: number, now = Date.now()): Date {
  const today = parseIsoDateUtc(zonedDateIso(now, timezone));
  if (cutoffHour == null) return today;
  const tomorrow = new Date(today);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return isCutoffPassed(cutoffMsFor(utcIso(tomorrow), cutoffHour, timezone), now) ? tomorrow : today;
}

// Validate a customer-chosen subscription start date.
// - must be on/after tomorrow (no past, no same-day); `today` comes from appToday, so it is
//   already tomorrow once the cutoff has passed
// - must be one of the option's delivery days, weekend included: the start date is the first delivery
export function validateStartDate(startDate: string, deliveryDays: readonly string[], today: Date): void {
  const start = parseIsoDateUtc(startDate); // throws on malformed
  if (utcIso(start) < addDaysIso(utcIso(today), 1)) {
    throw new ValidationError("Start date must be on or after the next available weekday");
  }
  if (!deliveryDays.includes(weekdayKey(start))) {
    const picked = start.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
    const allowed = deliveryDays.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(", ");
    throw new ValidationError(`This plan doesn't deliver on ${picked}s. Choose a start date on ${allowed}.`);
  }
}

/** The first delivery of a (re)built schedule must still be ahead of its cutoff. */
export function assertFirstDeliveryOpen(first: { deliveryDate: string; cutoffAt: number } | undefined, now = Date.now()): void {
  if (first && isCutoffPassed(first.cutoffAt, now)) {
    throw new ValidationError(`The cutoff for ${first.deliveryDate} has passed. Pick a later start date`);
  }
}

/**
 * Earliest start a plan can take: tomorrow, or `minStartDate` when later (the day after a
 * running plan), moved forward to one of the option's delivery days that is not a closed (holiday) day.
 */
export function earliestPlanStart(
  today: Date,
  deliveryDays: readonly string[],
  minStartDate: string | null = null,
  closed: ReadonlySet<string> = new Set(),
): string {
  return startWindow(addDaysIso(utcIso(today), 1), minStartDate, deliveryDays, closed).earliest;
}

/** The earliest date a start may be picked (`tomorrow`, or a later `minStartDate`) and the first day on/after it the plan starts on. */
export function startWindow(tomorrow: string, minStartDate: string | null | undefined, allowedStartDays: readonly string[], closed: ReadonlySet<string>) {
  const minDate = minStartDate && minStartDate > tomorrow ? minStartDate : tomorrow;
  return { minDate, earliest: firstStartOnOrAfter(minDate, allowedStartDays, closed) };
}

/**
 * First day on/after `fromIso` whose weekday is in `allowed` and is not closed. Looks two
 * weeks ahead, or a year when days are closed so a run of holidays cannot hand one back;
 * `fromIso` itself only if nothing qualifies in that span.
 */
export function firstStartOnOrAfter(fromIso: string, allowed: readonly string[], closed: ReadonlySet<string> = new Set()): string {
  const d = parseIsoDateUtc(fromIso);
  const span = closed.size ? 366 : 14;
  for (let i = 0; i < span; i++, d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = utcIso(d);
    if (allowed.includes(weekdayKey(d)) && !closed.has(iso)) return iso;
  }
  return fromIso;
}

/** The first `count` days a plan may start on from `fromIso`, by the same rule as `firstStartOnOrAfter`. */
export function startDates(fromIso: string, allowed: readonly string[], closed: ReadonlySet<string>, count: number): string[] {
  const out: string[] = [];
  for (let from = fromIso; out.length < count; ) {
    const day = firstStartOnOrAfter(from, allowed, closed);
    if (closed.has(day) || !allowed.includes(weekdayKey(parseIsoDateUtc(day)))) break;
    out.push(day);
    from = addDaysIso(day, 1);
  }
  return out;
}

/** Weekdays an order may start on: the option's delivery days, since the start date is its first delivery. */
export function planStartDays(deliveryDays: readonly string[]): string[] {
  return [...deliveryDays];
}

/** planStartDays of a frequency row; a legacy row with no weekdays gets its key's days, the same on client and server. */
export function frequencyStartDays(freq: { key: string; weekdays: readonly string[] | null | undefined }): string[] {
  return planStartDays(orderDeliveryDays({ frequencyKey: freq.key, weekdays: freq.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false }));
}

import { dayAllowed, type AllowedDays, WEEK_DAYS, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { parseIsoDateUtc, weekdayKey, nextWeekday, ValidationError } from "@foundry/commons";
import { validateStartDate } from "@/lib/dates/start-date";
import { addDaysIso, isWeekendDay, utcIso, daysBetween } from "@foundry/commons/util/dates";

/** A trial runs inside one week: at most 5 days. */
export const TRIAL_MAX_DAYS = 5;

export function orderedTrialWeekdays(days: readonly string[]): DayOfWeek[] {
  const picked = new Set(days);
  return WEEK_DAYS.filter((d) => picked.has(d));
}

/** Send days for a trial of this meal: Sat/Sun drop out when the meal has no weekend dish, and days outside the
 *  meal size's allowed days (e.g. Tue/Thu for a non-veg-only size) drop out too. */
export function trialSendDays(weekdays: readonly string[], servesWeekends: boolean, allowed?: AllowedDays): DayOfWeek[] {
  return orderedTrialWeekdays(weekdays).filter((d) => (servesWeekends || (!isWeekendDay(d))) && dayAllowed(d, allowed));
}

/**
 * A franchise's trial rules: the delivery frequency a trial rides (its days are the
 * send days) and up to how many of those days a trial takes. maxDays null = trials off.
 * For a quantity category `maxDays` holds the most meals a trial may take and `minUnits` the fewest.
 */
export type TrialSettings = { frequencyKey: string | null; weekdays: string[]; maxDays: number | null; minUnits: number | null };

/** Most days a trial may take with these send days: one per send day, within one week. */
export function trialDaysCap(weekdays: readonly string[]): number {
  return Math.min(orderedTrialWeekdays(weekdays).length, TRIAL_MAX_DAYS);
}

/** Throws unless maxDays fits the frequency's days (and 5). */
export function assertTrialMax(maxDays: number, weekdays: readonly string[]): void {
  const cap = trialDaysCap(weekdays);
  if (!Number.isInteger(maxDays) || maxDays < 1 || maxDays > cap) {
    throw new ValidationError(`Max days must be 1 to ${cap} for this delivery frequency`);
  }
}

/**
 * Which weekdays a trial uses and how many tiffins. Staff pick weekdays (one
 * tiffin on each, from the start date); without picks it is a plain count over
 * every allowed send day.
 */
export function resolveTrialDays(
  allowed: readonly DayOfWeek[],
  maxDays: number,
  picks: readonly string[] | undefined,
  count: number | undefined,
  minDays = 1,
): { sendDays: DayOfWeek[]; length: number } {
  const picked = picks?.length ? orderedTrialWeekdays(picks) : null;
  if (picked) {
    const off = picked.filter((d) => !allowed.includes(d));
    if (off.length) throw new ValidationError(`Trials aren't sent on ${off.join(", ")}`);
  }
  const length = picked ? picked.length : count;
  // One tiffin per send day inside a single week, so never more than the send days allow.
  const cap = Math.min(maxDays, allowed.length, TRIAL_MAX_DAYS);
  if (length == null || !Number.isInteger(length) || length < minDays || length > cap) {
    throw new ValidationError(`Choose ${minDays} to ${cap} days`);
  }
  return { sendDays: picked ?? [...allowed], length };
}

/** The meals of a quantity trial: a whole number from the category's minimum (1 if unset) to its maximum. */
export function resolveTrialMeals(settings: Pick<TrialSettings, "minUnits" | "maxDays">, meals: number | undefined): number {
  const { maxDays } = settings;
  if (maxDays == null) throw new ValidationError("Trials aren't available right now");
  const min = settings.minUnits ?? 1;
  if (meals == null || !Number.isInteger(meals) || meals < min || meals > maxDays) throw new ValidationError(`Choose ${min} to ${maxDays} meals`);
  return meals;
}

/** Toggle one trial day: never below 1 or above `maxDays`, only send days, in week order. */
export function toggleTrialPick(prev: readonly string[], day: string, sendDays: readonly string[], maxDays: number): DayOfWeek[] {
  const next = prev.includes(day)
    ? (prev.length > 1 ? prev.filter((d) => d !== day) : prev)
    : prev.length < maxDays ? [...prev, day] : prev;
  return orderedTrialWeekdays(next).filter((d) => sendDays.includes(d));
}

export function nextTrialStart(fromIso: string, days: readonly string[]): string | null {
  const cursor = parseIsoDateUtc(fromIso);
  for (let i = 0; i < 7; i++) {
    if (days.includes(weekdayKey(cursor))) return utcIso(cursor);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return null;
}

export function trialDeliveryDates(startDate: string, length: number, weekdays: readonly string[]): string[] {
  if (!Number.isInteger(length) || length < 1) throw new ValidationError("Choose at least 1 trial day");
  const allowed = new Set(weekdays);
  const start = parseIsoDateUtc(startDate);
  if (!allowed.has(weekdayKey(start))) throw new ValidationError("A trial can't be sent on that day");
  const dates: string[] = [];
  const cursor = new Date(start);
  for (let i = 0; dates.length < length && i < 400; i++) {
    if (allowed.has(weekdayKey(cursor))) dates.push(utcIso(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (dates.length !== length) throw new ValidationError("Couldn't place every trial day on the selected weekdays");
  return dates;
}

/** Weeks stored on the order so the overlap window covers the last trial delivery. */
export function durationWeeksCovering(startDate: string, lastDate: string): number {
  const spanDays = daysBetween(startDate, lastDate) + 1;
  return Math.max(1, Math.ceil(spanDays / 7));
}

/**
 * Start must be an allowed send day, and not before the next bookable day.
 * Weekday starts use the same floor as a normal plan. A Saturday or Sunday
 * start is allowed when that day is a send day, as long as it is after today.
 */
export function assertTrialStart(startDate: string, weekdays: readonly string[], today: Date): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate ?? "")) throw new ValidationError("Pick a start date");
  const start = parseIsoDateUtc(startDate);
  const wk = weekdayKey(start);
  if (!weekdays.includes(wk)) throw new ValidationError("A trial can't be sent on that day");
  if (isWeekendDay(wk)) {
    const tomorrow = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1));
    if (start.getTime() < tomorrow.getTime()) {
      throw new ValidationError("Start date must be on or after the next available day");
    }
    return;
  }
  validateStartDate(startDate, [...weekdays], today);
}

/** First bookable start: next weekday, or tomorrow when a weekend is a send day. */
export function earliestTrialIso(today: Date, weekdays: readonly string[]): string {
  if (weekdays.includes("sat") || weekdays.includes("sun")) {
    return addDaysIso(utcIso(today), 1);
  }
  return utcIso(nextWeekday(today));
}

// Plan builder rules, from the Figma "Developer note — checkout handoff".
// To confirm with the owner: the Monday–Saturday week and the 9:00 PM cut-off are carried over
// from Aklé as assumptions.

import { type BusinessRules, cutoffAtFor, DEFAULT_RULES, isDeliveryDayFor } from "./rules";

// The defaults until Settings says otherwise; callers that know the saved rules pass them in.
export const TIME_ZONE = DEFAULT_RULES.timeZone;
export const CUTOFF_HOUR = DEFAULT_RULES.cutoffHour;

export const DURATIONS = [
  { days: 3, note: "Trial" },
  { days: 6, note: "1 week" },
  { days: 26, note: "1 month" },
  { days: 52, note: "2 months" },
] as const;

/** The written-in plans the kitchen still returns; all of them when it returns none of theirs. */
export function offeredPlans<P extends { id: string }>(plans: readonly P[], keys: readonly string[]): readonly P[] {
  const on = plans.filter((p) => keys.includes(p.id));
  return on.length ? on : plans;
}

// Dates are UTC-midnight Date objects standing for a calendar day in Dubai.
const DAY = 86_400_000;
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const isDeliveryDay = (d: Date, rules: BusinessRules = DEFAULT_RULES) => isDeliveryDayFor(d, rules);
export const toIso = (d: Date) => d.toISOString().slice(0, 10);
export const fromIso = (s: string) => new Date(`${s}T00:00:00Z`);
export const mondayOf = (date: string) => toIso(addDays(fromIso(date), -((fromIso(date).getUTCDay() + 6) % 7)));

/** Today in the business timezone, and the earliest first delivery for an order placed now. */
export function startWindow(now: Date, rules: BusinessRules = DEFAULT_RULES) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: rules.timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const today = fromIso(`${parts.year}-${parts.month}-${parts.day}`);
  // Tomorrow is still open until its own cutoff (a dated change can move it); after that, the day after.
  let earliest = addDays(today, 1);
  if (cutoffAtFor(toIso(earliest), rules) <= now.getTime()) earliest = addDays(earliest, 1);
  while (!isDeliveryDay(earliest, rules)) earliest = addDays(earliest, 1);
  return { today, earliest };
}

export function firstDeliveryFrom(from: Date, rules: BusinessRules = DEFAULT_RULES): Date {
  let d = from;
  while (!isDeliveryDay(d, rules)) d = addDays(d, 1);
  return d;
}

/** The first delivery day on or after the first Monday past `earliest`. */
export function nextMondayStart(earliest: Date, rules: BusinessRules = DEFAULT_RULES): Date {
  return firstDeliveryFrom(addDays(earliest, 7 - ((earliest.getUTCDay() + 6) % 7)), rules);
}

/** The date of the last of `days` deliveries, counting delivery days from `start`. */
export function lastDelivery(start: Date, days: number, rules: BusinessRules = DEFAULT_RULES): Date {
  let d = start;
  let left = days - (isDeliveryDay(start, rules) ? 1 : 0);
  while (left > 0) {
    d = addDays(d, 1);
    if (isDeliveryDay(d, rules)) left--;
  }
  return d;
}

export const formatDay = (d: Date) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
export const formatAed = (n: number) => {
  const digits = Math.round(n * 100) % 100 ? 2 : 0;
  return `AED ${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

import { cutoffMsFor } from "@foundry/commons";

/** A cutoff hour for a run of delivery dates. `untilDate` null means it stays until cancelled. */
export type CutoffChange = { fromDate: string; untilDate: string | null; hour: number; createdAt: number };

/** What Settings controls. Currency is AED and is not a setting. */
export type BusinessRules = {
  timeZone: string;
  /** Weekdays that deliver, 0 = Sunday .. 6 = Saturday. */
  deliveryDays: readonly number[];
  /** The stored kitchen days, set only when order periods replace them: orders sold without their own weekdays still run on these. */
  kitchenDays?: readonly number[];
  /** Whole hour 0-23: orders for a date close at this hour the evening before. */
  cutoffHour: number;
  /** ISO dates with no delivery. */
  holidays: readonly string[];
  cutoffChanges: readonly CutoffChange[];
};

// Until the owner edits Settings: Dubai, Monday to Saturday, 9 PM (the Aklé/Figma assumptions in plan-builder.ts).
export const DEFAULT_RULES: BusinessRules = { timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5, 6], cutoffHour: 21, holidays: [], cutoffChanges: [] };

/** How a frequency stores its days, as TiffinGrab does; the index is the weekday number. */
export const WEEKDAY_CODES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];
export const dayNumbers = (codes: readonly string[]): number[] => WEEKDAY_CODES.flatMap((c, i) => (codes.includes(c) ? [i] : []));
/** Monday first, once each. */
export const sortedWeekdays = (codes: readonly string[]): WeekdayCode[] => [...WEEKDAY_CODES.slice(1), WEEKDAY_CODES[0]].filter((c) => codes.includes(c));

/** The rules one order runs on: its own weekdays, else the kitchen's stored days. */
export const orderRules = (rules: BusinessRules, weekdays: readonly string[] | null | undefined): BusinessRules => ({
  ...rules,
  deliveryDays: weekdays?.length ? dayNumbers(weekdays) : (rules.kitchenDays ?? rules.deliveryDays),
});

/** The cutoff hour for a delivery date: the newest change covering it, else the base hour. */
export function cutoffHourOn(date: string, rules: BusinessRules): number {
  let newest: CutoffChange | undefined;
  for (const c of rules.cutoffChanges) {
    if (c.fromDate <= date && (c.untilDate == null || c.untilDate >= date) && (!newest || c.createdAt >= newest.createdAt)) newest = c;
  }
  return newest?.hour ?? rules.cutoffHour;
}

/** The instant orders for `dateIso` close: that date's cutoff hour, in the business timezone, the evening before. */
export const cutoffAtFor = (dateIso: string, rules: BusinessRules): number => cutoffMsFor(dateIso, cutoffHourOn(dateIso, rules), rules.timeZone);

/** Whether a Date standing for a calendar day (UTC midnight) is a delivery day. */
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The delivery week as copy: "Mon–Sat" for a run, "Mon, Wed, Fri" otherwise, "every day" for all seven. */
export function deliveryDaysLabel(rules: BusinessRules): string {
  // Monday first, so a week ending on Sunday still reads as one run.
  const days = [...rules.deliveryDays].map((d) => (d + 6) % 7).sort((a, b) => a - b);
  if (days.length === 7) return "every day";
  const name = (d: number) => SHORT[(d + 1) % 7];
  const run = days.length > 2 && days[days.length - 1] - days[0] === days.length - 1;
  return run ? `${name(days[0])}–${name(days[days.length - 1])}` : days.map(name).join(", ");
}

export const isDeliveryDayFor = (day: Date, rules: BusinessRules): boolean =>
  rules.deliveryDays.includes(day.getUTCDay()) && !rules.holidays.includes(day.toISOString().slice(0, 10));

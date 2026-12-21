// Which day of the menu cycle a calendar date serves. The owner's 60-Day Planner counts every
// calendar day, Sundays included, from the "Menu cycle start date" in Costing & Pricing.
export const CYCLE_DAYS = 14;
export const DEFAULT_CYCLE_START = "2026-09-01";

const DAY_MS = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function cycleDay(dateIso: string, startIso: string = DEFAULT_CYCLE_START, length: number = CYCLE_DAYS): number {
  const days = Math.round((utc(dateIso) - utc(startIso)) / DAY_MS);
  // Dates before the start still land on the right day, counting backwards.
  return (((days % length) + length) % length) + 1;
}

/** The next `count` dates, from `fromIso` on, that serve a given cycle day. */
export function cycleDates(day: number, fromIso: string, startIso: string = DEFAULT_CYCLE_START, length: number = CYCLE_DAYS, count = 3): string[] {
  const first = (day - cycleDay(fromIso, startIso, length) + length) % length;
  return Array.from({ length: count }, (_, i) => new Date(utc(fromIso) + (first + i * length) * DAY_MS).toISOString().slice(0, 10));
}

/** The first date on or after `fromIso` that serves a cycle day, or null for a day outside the cycle (dishes added in the app have day 0). */
export function nextCycleDate(day: number, fromIso: string, startIso: string = DEFAULT_CYCLE_START, length: number = CYCLE_DAYS): string | null {
  return day >= 1 && day <= length ? cycleDates(day, fromIso, startIso, length, 1)[0]! : null;
}

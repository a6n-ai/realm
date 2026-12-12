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

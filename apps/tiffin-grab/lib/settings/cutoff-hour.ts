import { cutoffMsFor } from "@foundry/commons";
import { addDaysIso, mondayIndex } from "@foundry/commons/util/dates";
import type { DayOfWeek } from "@/db/schema/enums";

export type CutoffChange = { fromDate: string; untilDate: string | null; hour: number; createdAt: number };
/** A food category that closes its whole Monday-to-Sunday delivery week on `weekday` of the week before. */
export type WeeklyCutoff = { weekday: DayOfWeek; hour: number };
type Base = { baseCutoffHour: number; cutoffChanges: readonly CutoffChange[]; timezone: string };
export type CutoffRules = Base & { weeklyCutoffs: Readonly<Record<string, WeeklyCutoff>> };
/** One category's cutoff. `weekly` is required so a caller cannot skip choosing a category. */
export type CutoffSettings = Base & { weekly: WeeklyCutoff | null };

export const cutoffSettingsFor = (rules: CutoffRules, category: string | null): CutoffSettings => ({
  baseCutoffHour: rules.baseCutoffHour,
  cutoffChanges: rules.cutoffChanges,
  timezone: rules.timezone,
  weekly: (category && rules.weeklyCutoffs[category]) || null,
});

const DAYS_BEFORE_MONDAY: Record<DayOfWeek, number> = { mon: 7, tue: 6, wed: 5, thu: 4, fri: 3, sat: 2, sun: 1 };

/** The cutoff hour for a delivery date: the newest change covering it, else the base hour. */
export function cutoffHourOn(date: string, base: number, changes: readonly CutoffChange[]): number {
  let newest: CutoffChange | undefined;
  for (const c of changes) {
    if (c.fromDate <= date && (c.untilDate == null || c.untilDate >= date) && (!newest || c.createdAt >= newest.createdAt)) newest = c;
  }
  return newest?.hour ?? base;
}

export function cutoffAtFor(date: string, s: CutoffSettings): number {
  if (!s.weekly) return cutoffMsFor(date, cutoffHourOn(date, s.baseCutoffHour, s.cutoffChanges), s.timezone);
  // cutoffMsFor closes on the day before the date given, so pass the day after the closing day.
  const closes = addDaysIso(date, -mondayIndex(date) - DAYS_BEFORE_MONDAY[s.weekly.weekday]);
  return cutoffMsFor(addDaysIso(closes, 1), s.weekly.hour, s.timezone);
}

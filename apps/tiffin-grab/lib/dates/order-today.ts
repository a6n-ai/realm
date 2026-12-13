import { parseIsoDateUtc } from "@foundry/commons";
import { addDaysIso, mondayIndex, utcIso } from "@foundry/commons/util/dates";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appToday } from "@/lib/dates/start-date";
import { cutoffAtFor, type WeeklyCutoff } from "@/lib/settings/cutoff-hour";

type Snapshot = { timezone?: string; cutoffHour?: number; weeklyCutoffs?: Readonly<Record<string, WeeklyCutoff>> };

/**
 * `appToday` for a food category: the day before the first date that can still be ordered. A weekly category skips to
 * the day before the first Monday whose week is still open.
 */
export function orderToday(s: Snapshot, category: string | null | undefined, now = Date.now()): Date {
  const weekly = category ? s.weeklyCutoffs?.[category] : undefined;
  if (!weekly) return appToday(s.timezone, s.cutoffHour, now);
  const settings = { baseCutoffHour: 0, cutoffChanges: [], timezone: s.timezone ?? "America/Toronto", weekly };
  const today = utcIso(appToday(settings.timezone, undefined, now));
  let monday = addDaysIso(today, 7 - mondayIndex(today));
  while (isCutoffPassed(cutoffAtFor(monday, settings), now)) monday = addDaysIso(monday, 7);
  return parseIsoDateUtc(addDaysIso(monday, -1));
}

/** `today` as already computed for the app, replaced only for a category that closes weekly. */
export const todayFor = (today: Date, s: Snapshot, category: string | null | undefined): Date =>
  category && s.weeklyCutoffs?.[category] ? orderToday(s, category) : today;

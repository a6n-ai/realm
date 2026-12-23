import { isoDateInZone } from "@foundry/commons/util/dates";

/** Null when the whole range is still ahead. Day-grain views use it so future days are not plotted or averaged as zero. */
export function clampToToday(range: { from: string; to: string }, tz: string, now = Date.now()): { from: string; to: string } | null {
  const today = isoDateInZone(now, tz);
  if (range.from > today) return null;
  return { from: range.from, to: range.to < today ? range.to : today };
}

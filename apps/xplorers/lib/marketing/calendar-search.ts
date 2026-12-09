import type { CalendarSearch } from "./calendar.page-data";

const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 40) : undefined);

/** The calendar reads these four strings off the URL; anything else is dropped. */
export function calendarSearch(v: unknown): CalendarSearch {
  const s = (v ?? {}) as Record<string, unknown>;
  return { from: text(s.from), to: text(s.to), view: text(s.view), date: text(s.date) };
}

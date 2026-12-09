import { monthGrid } from "@/lib/sessions/calendar";
import { isRealDay, parseRange, toPublicCalendarRows } from "@/lib/sessions/calendar-events";
import { studioSessionsService } from "@/lib/services/studio-sessions.service";
import { dayKey } from "@/lib/sessions/timezone";

export type CalendarSearch = { from?: string; to?: string; view?: string; date?: string };

/** Published sessions for the shared calendar; a click goes to booking, or to login first. */
export async function publicCalendarData(search: CalendarSearch, signedIn: boolean) {
  const timeZone = await studioSessionsService.timezone();
  const today = dayKey(new Date(), timeZone);
  const grid = monthGrid(today.slice(0, 7));
  const { from, to } = parseRange(search.from, search.to, { from: grid[0]!.date, to: grid.at(-1)!.date });
  const rows = await studioSessionsService.listRange(from, to, { publicOnly: true });
  return {
    sessions: toPublicCalendarRows(rows),
    defaultView: search.view === "month" ? ("month" as const) : ("week" as const),
    defaultDate: isRealDay(search.date) ? search.date : today,
    timeZone,
    from,
    to,
    target: signedIn ? ("book" as const) : ("login" as const),
  };
}

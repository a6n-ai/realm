import { SessionsCalendar } from "@/components/calendar/sessions-calendar";
import type { publicCalendarData } from "@/lib/marketing/calendar.page-data";

/** Published sessions on the shared calendar; a click goes to booking, or to login first. */
export function PublicCalendar({ calendar }: { calendar: Awaited<ReturnType<typeof publicCalendarData>> }) {
  return <SessionsCalendar {...calendar} />;
}

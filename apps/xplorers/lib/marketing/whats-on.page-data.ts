import { publicCalendarData, type CalendarSearch } from "./calendar.page-data";
import { sessionGroupsData } from "./sessions.page-data";

export async function whatsOnPageData(search: CalendarSearch) {
  const { groups, signedIn } = await sessionGroupsData();
  return { groups, signedIn, calendar: await publicCalendarData(search, signedIn) };
}

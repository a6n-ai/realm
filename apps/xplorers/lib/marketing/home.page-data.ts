import { loadPublicClasses } from "@/lib/sessions/public";
import { publicCalendarData, type CalendarSearch } from "./calendar.page-data";
import { priceTableData } from "./price-table.page-data";
import { sessionGroupsData } from "./sessions.page-data";

const HOME_CLASSES = 6;
const HOME_DAYS = 2;

export async function homePageData(search: CalendarSearch) {
  const [classes, { groups, signedIn }, prices] = await Promise.all([loadPublicClasses(), sessionGroupsData(HOME_DAYS), priceTableData()]);
  return { classes: classes.slice(0, HOME_CLASSES), groups, signedIn, prices, calendar: await publicCalendarData(search, signedIn) };
}

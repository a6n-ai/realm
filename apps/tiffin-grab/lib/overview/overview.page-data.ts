import { can } from "@/lib/auth/guards";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { dayServiceSummary } from "@/lib/menu/daily-labels.service";
import { listUnfixable } from "@/lib/menu/meal-fill.service";
import { menuService } from "@/lib/menu/menu.service";
import { getOptimoRouteStatus } from "@/lib/optimoroute/config";
import { nextRoutePushStatus } from "@/lib/optimoroute/push-status";
import { getDriverLanes, getKitchenWeek, getKitchenWeekDishes, getOverviewSeries, staffFirstName } from "@/lib/overview/overview.service";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { coversAllOrgs, getTodayCounts, getTodayQueue, listReviewPayments } from "@/lib/today/today.service";
import { overviewWith } from "./overview-core";

export type { ActionLine, OverviewPerms } from "./overview-core";

type Session = NonNullable<Parameters<typeof resolveSessionVisibleOrgIds>[0]> & { user: { email: string } };

export const { glanceData, needsActionData, serviceData, menusData, routeData, kitchenData, overviewPageData } = overviewWith<Session>({
  visibleOrgs: resolveSessionVisibleOrgIds,
  can,
  settings: getAppSettings,
  staffFirstName,
  coversAllOrgs,
  getOverviewSeries,
  getTodayCounts,
  getTodayQueue,
  listReviewPayments,
  foodCategoryRef,
  listWeeks: (category) => menuService.listWeeks(category),
  listUnfixable,
  dayServiceSummary,
  getOptimoRouteStatus,
  nextRoutePushStatus,
  getDriverLanes,
  getKitchenWeek,
  getKitchenWeekDishes: (_visible, monday) => getKitchenWeekDishes(monday),
});

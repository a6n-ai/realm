import type { Db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { dayServiceSummary } from "@/lib/menu/daily-labels.service.d1";
import { listUnfixable } from "@/lib/menu/meal-fill.service.d1";
import { listWeeks } from "@/lib/menu/menu.d1";
import { getOptimoRouteStatusD1, nextRoutePushStatusD1 } from "@/lib/optimoroute/status.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { coversAllOrgs, getTodayCountsD1, getTodayQueueD1, listReviewPayments } from "@/lib/today/today.service.d1";
import { overviewWith } from "./overview-core";
import { getDriverLanes, getKitchenWeek, getKitchenWeekDishes, getOverviewSeries, staffFirstName } from "./overview.service.d1";

export type { ActionLine, OverviewPerms } from "./overview-core";

type Session = { user: { id: string; email: string; platformRole?: string | null }; session?: { activeOrganizationId?: string | null } };

/** The Overview on D1. `hasOptimoKey` says whether the OptimoRoute key is set on the Worker; the key itself never reaches the page. */
export const overviewD1 = (db: Db, hasOptimoKey: boolean) =>
  overviewWith<Session>({
    visibleOrgs: (session) => resolveSessionVisibleOrgIds(session),
    can,
    settings: () => getAppSettingsD1(db),
    staffFirstName: (email) => staffFirstName(db, email),
    coversAllOrgs: (visible) => coversAllOrgs(db, visible),
    getOverviewSeries: (visible, today, now) => getOverviewSeries(db, visible, today, now),
    getTodayCounts: (visible, today) => getTodayCountsD1(db, visible, today),
    getTodayQueue: (visible, now, kinds) => getTodayQueueD1(db, visible, now, kinds),
    listReviewPayments: (visible, limit) => listReviewPayments(db, visible, limit),
    foodCategoryRef: () => foodCategoryRef(db),
    listWeeks: (category) => listWeeks(db, category),
    listUnfixable: (visible) => listUnfixable(db, d1CalendarDeps(db), visible),
    // Only the all-clients view reads it, so it is not scoped.
    dayServiceSummary: (today) => dayServiceSummary(db, today, "all"),
    getOptimoRouteStatus: () => getOptimoRouteStatusD1(db, hasOptimoKey),
    nextRoutePushStatus: (today) => nextRoutePushStatusD1(db, today),
    getDriverLanes: (date) => getDriverLanes(db, date),
    getKitchenWeek: (visible, monday) => getKitchenWeek(db, visible, monday),
    getKitchenWeekDishes: (visible, monday) => getKitchenWeekDishes(db, visible, monday),
  });

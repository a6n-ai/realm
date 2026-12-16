import type { Db } from "@/db/d1/client";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { requestNow } from "@/lib/dates/request-now";
import { countMissedDeliveries, listMissedDeliveries } from "@/lib/deliveries/missed-deliveries.service.d1";
import { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service.d1";
import { withDefaultMonthD1, withListDatesD1 } from "@/lib/list/default-month.d1";
import { loadOrderFilterOptions, loadOwnerOptions } from "@/lib/list/facet-options.d1";
import { enabledCategories, planKeysByCategoryKey } from "@/lib/menu/dish-categories.d1";
import { nextOrder, orderQueueCount, upNextOrders } from "@/lib/orders/next-order.service.d1";
import { countMigratedWaiting } from "@/lib/orders/orders.service.d1";
import { getFreeTiffinStats, getLookOutStats, getOrdersOverview, getPaymentReviewStats } from "@/lib/orders/orders-stats.service.d1";
import { countFreeTiffinOrders, countPaymentReviewOrders } from "@/lib/orders/queries.d1";
import { planCostsForOrders } from "@/lib/pricing/meal-cost.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { countLookOutOrders, listOrdersPage } from "./orders-list.d1";
import { ordersListWith } from "./orders-list-core";

export type { OrderStat, OrderStatIcon } from "./orders-list-core";

/** The Orders page's data on D1. The page guard (order:read) stays in the route; the core gates finance, analytics and manage parts. */
export const ordersListD1 = (db: Db) =>
  ordersListWith({
    viewerId: async () => (await getSession())?.user.id,
    visibleOrgs: async () => resolveSessionVisibleOrgIds((await getSession())!),
    can,
    settings: () => getAppSettingsD1(db),
    withListDates: async (sp) => withListDatesD1(sp, (await getAppSettingsD1(db)).timezone),
    withDefaultMonth: async (sp) => withDefaultMonthD1(sp, (await getAppSettingsD1(db)).timezone),
    countMigratedWaiting: async () => countMigratedWaiting(db, await resolveSessionVisibleOrgIds((await getSession())!)),
    countLookOutOrders: (visible) => countLookOutOrders(db, visible),
    countMissedDeliveries: (visible) => countMissedDeliveries(db, visible),
    listMissedDeliveries: (visible) => listMissedDeliveries(db, visible),
    countPaymentReviewOrders: (visible) => countPaymentReviewOrders(db, visible),
    countFreeTiffinOrders: (visible, created) => countFreeTiffinOrders(db, visible, created),
    getLookOutStats: (visible, range, opts) => getLookOutStats(db, visible, range, opts),
    getPaymentReviewStats: (visible) => getPaymentReviewStats(db, visible),
    getFreeTiffinStats: (visible, range, today) => getFreeTiffinStats(db, visible, range, today),
    getOrdersOverview: async (range, visible) => getOrdersOverview(db, range, visible, { timezone: (await getAppSettingsD1(db)).timezone, now: requestNow() }),
    nextOrder: (scope, today) => nextOrder(db, scope, today),
    orderQueueCount: (scope, today) => orderQueueCount(db, scope, today),
    upNextOrders: (scope, today, after, limit) => upNextOrders(db, scope, today, after, limit),
    listOrdersPage: (condition, page, sort, visible, opts) => listOrdersPage(db, condition, page, sort ?? { column: "created", dir: "desc" }, visible, opts),
    planCostsForOrders: (ids) => planCostsForOrders(db, ids),
    loadOrderFilterOptions: (visible) => loadOrderFilterOptions(db, visible),
    loadOwnerOptions: async (visible) => loadOwnerOptions(db, visible, await requireStaffOrg()),
    listActiveLeadSources: () => listActiveLeadSources(db),
    loadCatalogSnapshot: async () => loadCatalogSnapshotD1(db, await getAppSettingsD1(db)),
    enabledCategories: () => enabledCategories(db),
    planKeysByCategoryKey: () => planKeysByCategoryKey(db),
  });

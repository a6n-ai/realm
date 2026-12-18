import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { countMissedDeliveries, listMissedDeliveries } from "@/lib/deliveries/missed-deliveries.service";
import { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service";
import { withDefaultMonth, withListDates } from "@/lib/list/default-month";
import { loadOrderFilterOptions, loadOwnerOptions } from "@/lib/list/facet-options";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { countLookOutOrders } from "@/lib/orders/look-out";
import { nextOrder, orderQueueCount, upNextOrders } from "@/lib/orders/next-order.service";
import { countMigratedWaiting, listOrdersPage } from "@/lib/orders/orders.service";
import { getFreeTiffinStats, getLookOutStats, getOrdersOverview, getPaymentReviewStats } from "@/lib/orders/orders-stats.service";
import { countFreeTiffinOrders, countPaymentReviewOrders } from "@/lib/orders/queries";
import { planCostsForOrders } from "@/lib/pricing/meal-cost";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { ordersListWith } from "./orders-list-core";

export type { OrderStat, OrderStatIcon } from "./orders-list-core";

// The Orders page's data, shared by both apps. The page guard (order:read) stays in each app;
// the payment view (finance:read), plan costs (analytics:read) and start/missed controls (order:manage) are gated in the core.
export const { migratedWaiting, orderViewCounts, orderStats, nextOrderData, orderListData, newOrderData, ordersPageData } = ordersListWith({
  viewerId: async () => (await getSession())?.user.id,
  visibleOrgs: async () => resolveSessionVisibleOrgIds(await getSession()),
  can,
  settings: getAppSettings,
  withListDates,
  withDefaultMonth,
  countMigratedWaiting: () => countMigratedWaiting(),
  countLookOutOrders,
  countMissedDeliveries,
  listMissedDeliveries,
  countPaymentReviewOrders,
  countFreeTiffinOrders,
  getLookOutStats,
  getPaymentReviewStats,
  getFreeTiffinStats,
  getOrdersOverview,
  nextOrder,
  orderQueueCount,
  upNextOrders,
  listOrdersPage,
  planCostsForOrders,
  loadOrderFilterOptions,
  loadOwnerOptions: () => loadOwnerOptions(),
  listActiveLeadSources,
  loadCatalogSnapshot: () => loadCatalogSnapshot(),
  enabledCategories: () => dishCategoriesService.enabledCategories(),
  planKeysByCategoryKey: () => dishCategoriesService.planKeysByCategoryKey(),
});

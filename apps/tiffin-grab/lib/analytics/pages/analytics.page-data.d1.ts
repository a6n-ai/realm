import type { Db } from "@/db/d1/client";
import { getByCategory, getByPlan, getByZone, getComplaintDaily, getComplaintKpis, getNeedsAttention, getPriorityMix, getRepeatCustomers, getStatusMix, getTopIssues } from "@/lib/analytics/complaints.service.d1";
import { getCustomerStats, getSignupDaily, getSignupTrend, getSubscriptionMix, getTopCities } from "@/lib/analytics/customers.service.d1";
import { getEmployeeRollup } from "@/lib/analytics/employees.service.d1";
import { getLeadStats, getLeadsByStage, getLostReasonBreakdown, getRenewalsByRound, getSourcePerformance } from "@/lib/analytics/leads.service.d1";
import { revenueTotals } from "@/lib/analytics/metrics/money.d1";
import { needsReviewRows } from "@/lib/analytics/metrics/needs-review.d1";
import { countCustomers, countOrders } from "@/lib/analytics/metrics/orders.d1";
import { getDeliveriesDaily, getDeliveryStatusMix, getOperationsStats, getRouteLoadByDriver } from "@/lib/analytics/operations.service.d1";
import { getOrderCostReport, getOrderCostsByDay } from "@/lib/analytics/order-weeks.service.d1";
import { getDailyScorecard, getTrialToPlanConversion } from "@/lib/analytics/overview.service.d1";
import { getAddonSales, getPaidByTier, getPaidByTierAndDiet, getPickers, getProductSales, getProductStats, getSizeSales, getTopDishes } from "@/lib/analytics/products.service.d1";
import { getProfitabilityReport } from "@/lib/analytics/profitability.service.d1";
import { getRevenueCohortMix, getRevenueReport } from "@/lib/analytics/revenue.service.d1";
import { resolveAnalyticsScope } from "@/lib/analytics/metrics/scope.d1";
import { REVENUE_METHODS } from "@/lib/analytics/revenue.service.d1";
import { getAnalyticsFilterOptions } from "@/lib/analytics/shared-filters.d1";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getMoneyFormatter } from "@/lib/wire/settings.d1";
import { customersWith } from "./customers-core";
import { complaintsWith } from "./complaints-core";
import { employeesWith } from "./employees-core";
import { leadsWith } from "./leads-core";
import { operationsWith } from "./operations-core";
import { overviewWith } from "./overview-core";
import { productsWith } from "./products-core";
import { profitabilityWith } from "./profitability-core";
import { revenueWith } from "./revenue-core";
import { shellWith } from "./shell-core";

/** Binds a D1 service function (db first) to one database, leaving the arguments the page passes. */
const bound = (db: Db) => <A extends unknown[], R>(f: (db: Db, ...a: A) => R) => (...a: A): R => f(db, ...a);

/** The Analytics pages' data on D1: each page's logic is the same module the Postgres pages use, over D1 services. */
export const analyticsPagesD1 = (db: Db) => {
  const w = bound(db);
  const visibleOrgs = async () => resolveSessionVisibleOrgIds(await getSession());
  return {
    shell: shellWith({
      visibleOrgs,
      resolveScope: async (sp) => resolveAnalyticsScope(sp, await visibleOrgs(), await getAppSettingsD1(db)),
      can,
      getAnalyticsFilterOptions: w(getAnalyticsFilterOptions),
      revenueMethods: REVENUE_METHODS,
    }),
    customers: customersWith({
      getCustomerStats: w(getCustomerStats),
      getSignupDaily: w(getSignupDaily),
      getSignupTrend: w(getSignupTrend),
      getSubscriptionMix: w(getSubscriptionMix),
      getTopCities: w(getTopCities),
    }),
    complaints: complaintsWith({
      getByCategory: w(getByCategory),
      getByPlan: w(getByPlan),
      getByZone: w(getByZone),
      getComplaintDaily: w(getComplaintDaily),
      getComplaintKpis: w(getComplaintKpis),
      getNeedsAttention: w(getNeedsAttention),
      getPriorityMix: w(getPriorityMix),
      getRepeatCustomers: w(getRepeatCustomers),
      getStatusMix: w(getStatusMix),
      getTopIssues: w(getTopIssues),
    }),
    employees: employeesWith({
      getEmployeeRollup: w(getEmployeeRollup),
      getMoneyFormatter,
    }),
    leads: leadsWith({
      getLeadStats: w(getLeadStats),
      getLeadsByStage: w(getLeadsByStage),
      getLostReasonBreakdown: w(getLostReasonBreakdown),
      getRenewalsByRound: w(getRenewalsByRound),
      getSourcePerformance: w(getSourcePerformance),
    }),
    operations: operationsWith({
      getDeliveriesDaily: w(getDeliveriesDaily),
      getDeliveryStatusMix: w(getDeliveryStatusMix),
      getOperationsStats: w(getOperationsStats),
      getRouteLoadByDriver: w(getRouteLoadByDriver),
    }),
    overview: overviewWith({
      countCustomers: w(countCustomers),
      countOrders: w(countOrders),
      getComplaintKpis: w(getComplaintKpis),
      getDailyScorecard: w(getDailyScorecard),
      getMoneyFormatter,
      getOrderCostsByDay: w(getOrderCostsByDay),
      getProfitabilityReport: w(getProfitabilityReport),
      getRevenueCohortMix: w(getRevenueCohortMix),
      getRevenueReport: w(getRevenueReport),
      getSubscriptionMix: w(getSubscriptionMix),
      getTrialToPlanConversion: w(getTrialToPlanConversion),
    }),
    products: productsWith({
      getAddonSales: w(getAddonSales),
      getMoneyFormatter,
      getPaidByTier: w(getPaidByTier),
      getPaidByTierAndDiet: w(getPaidByTierAndDiet),
      getPickers: w(getPickers),
      getProductSales: w(getProductSales),
      getProductStats: w(getProductStats),
      getSizeSales: w(getSizeSales),
      getTopDishes: w(getTopDishes),
      revenueTotals: w(revenueTotals),
    }),
    profitability: profitabilityWith({
      getMoneyFormatter,
      getOrderCostReport: w(getOrderCostReport),
      getProfitabilityReport: w(getProfitabilityReport),
    }),
    revenue: revenueWith({
      getMoneyFormatter,
      getRevenueReport: w(getRevenueReport),
      needsReviewRows: w(needsReviewRows),
    }),
  };
};

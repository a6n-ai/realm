import { getComplaintKpis } from "@/lib/analytics/complaints.service";
import { getSubscriptionMix } from "@/lib/analytics/customers.service";
import { countCustomers, countOrders } from "@/lib/analytics/metrics/orders";
import { getOrderCostsByDay } from "@/lib/analytics/order-weeks.service";
import { getDailyScorecard, getTrialToPlanConversion } from "@/lib/analytics/overview.service";
import { getProfitabilityReport } from "@/lib/analytics/profitability.service";
import { getRevenueCohortMix, getRevenueReport } from "@/lib/analytics/revenue.service";
import { getMoneyFormatter } from "@/lib/wire/settings.d1";
import { overviewWith } from "./overview-core";

export const {
  overviewSources,
  overviewUnit,
  overviewStats,
  overviewTrend,
  overviewCohort,
  overviewTrial,
  overviewStatus,
  overviewScorecard,
} = overviewWith({
  countCustomers,
  countOrders,
  getComplaintKpis,
  getDailyScorecard,
  getMoneyFormatter,
  getOrderCostsByDay,
  getProfitabilityReport,
  getRevenueCohortMix,
  getRevenueReport,
  getSubscriptionMix,
  getTrialToPlanConversion,
});

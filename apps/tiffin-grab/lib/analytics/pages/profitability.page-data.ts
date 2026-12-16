import { getOrderCostReport } from "@/lib/analytics/order-weeks.service";
import { getProfitabilityReport } from "@/lib/analytics/profitability.service";
import { getMoneyFormatter } from "@/lib/settings";
import { profitabilityWith } from "./profitability-core";

export const {
  profitabilityView,
  profitabilitySources,
  profitabilityNav,
  profitabilityAssumptions,
  profitabilityHeadline,
  profitabilityMigrated,
  profitabilityUnrated,
  profitabilityCards,
  profitabilityTrend,
  profitabilityCosts,
  profitabilityOrderWeeks,
} = profitabilityWith({
  getMoneyFormatter,
  getOrderCostReport,
  getProfitabilityReport,
});

import { getOrderCostReport } from "@/lib/analytics/order-weeks.service";
import { getProfitabilityReport } from "@/lib/analytics/profitability.service";
import { getMoneyFormatter } from "@/lib/wire/settings.d1";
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

import { isoDateInZone } from "@foundry/commons/util/dates";
// The reports both sides run, with fixed windows and a fixed clock.
export const NOW = Date.parse("2026-12-15T17:00:00Z");
export const TZ = "America/Toronto";
export const WINDOWS: Record<string, Record<string, string>> = { all: { dates: "all" }, year: { from: "2026-01-01", to: "2026-12-15" }, month: { from: "2026-11-01", to: "2026-11-30" } };
export const CALLS: Record<string, string[]> = {
  revenue: ["getRevenueReport", "getRevenueCohortMix"],
  customers: ["getCustomerStats", "getSignupDaily", "getSignupTrend", "getSubscriptionMix", "getTopCities"],
  leads: ["getLeadStats", "getLeadsByStage", "getLostReasonBreakdown", "getSourcePerformance", "getRenewalsByRound"],
  products: ["getProductStats", "getTopDishes", "getAddonSales", "getProductSales", "getSizeSales", "getPaidByTier", "getPaidByTierAndDiet"],
  operations: ["getOperationsStats"],
  profitability: ["getProfitabilityReport"],
  employees: ["getEmployeeRollup"],
  "order-weeks": ["getOrderCostReport", "getOrderCostsByDay"],
};

/** COMPARE_ONLY=a,b limits a run to those modules. */
export const modulesToRun = () => Object.keys(CALLS).filter((m) => !process.env.COMPARE_ONLY || process.env.COMPARE_ONLY.split(",").includes(m));


/** Arguments after the scope: most reports take `now`; the order-weeks reports take an ISO day range. */
export const argsAfterScope = (mod: string, scope: { fromMs: number; toMs: number; tz: string }): unknown[] =>
  mod === "order-weeks" ? [isoDateInZone(scope.fromMs, scope.tz), isoDateInZone(scope.toMs, scope.tz)] : [NOW];

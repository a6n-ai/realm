import { round2 } from "@foundry/commons/util/money";
import type { ProfitabilityAssumptions } from "@/lib/analytics/profitability";
import { mealCostFloor } from "@/lib/pricing/cost-floor";

export type OrderCosting = {
  /** Food + driver + other per-tiffin cost for the whole plan. */
  cost: number;
  /** Lowest pre-tax total allowed after discounts: cost grossed up by the minimum margin. */
  floor: number;
  /** Pre-tax total that keeps the target margin; discounts above it are not recommended. */
  target: number;
  targetMarginPct: number;
  minMarginPct: number;
};

function grossUp(cost: number, marginPct: number): number {
  return round2(cost / (1 - Math.min(marginPct, 95) / 100));
}

export function orderCosting(
  foodPerTiffin: number,
  tiffinCount: number,
  a: Pick<ProfitabilityAssumptions, "driverCostPerTiffin" | "otherCostPerTiffin" | "targetMarginPct" | "minMarginPct">,
): OrderCosting | null {
  const cost = mealCostFloor(foodPerTiffin + a.driverCostPerTiffin + a.otherCostPerTiffin, tiffinCount);
  if (cost == null) return null;
  return { cost, floor: grossUp(cost, a.minMarginPct), target: grossUp(cost, a.targetMarginPct), targetMarginPct: a.targetMarginPct, minMarginPct: a.minMarginPct };
}

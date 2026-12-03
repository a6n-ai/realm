import { revenueShortfall, type CostPart, type FreeTiffinCost, type ProfitabilityKpis } from "./profitability";

export type WaterfallBar = {
  label: string;
  value: number;
  /** Bar colour (a CSS colour or var); default: chart-2 for the start, good/bad by sign for steps. */
  fill?: string;
  /** A subtotal: drawn from zero to `value`, and the running total continues from it. */
  total?: boolean;
};

export type WaterfallData = {
  start: WaterfallBar;
  steps: WaterfallBar[];
  end: WaterfallBar;
};

const PLAN_FILL = "var(--chart-4)";
const COUPON_FILL = "var(--chart-1)";
const SHORT_FILL = "var(--chart-2)";
const FREE_FILL = "var(--chart-5)";

/**
 * List price of the delivered paid tiffins, less discounts, gives revenue; then each non-zero cost
 * as a negative step, ending at the net profit the stat card shows. All by delivery date, no cash.
 */
export function buildProfitWaterfall(
  k: Pick<ProfitabilityKpis, "revenue" | "profit" | "listValue" | "planDiscounts" | "coupons">,
  costParts: CostPart[],
  free?: FreeTiffinCost,
): WaterfallData {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const shortfall = revenueShortfall(k);
  // Free tiffins' cost leaves Food, Driver and Other and shows as one bar, so the end is still profit.
  const share: Record<string, number> = free ? { Food: free.food, Driver: free.driver, Other: free.other } : {};
  const freeCost = r2(Object.values(share).reduce((s, v) => s + v, 0));
  const parts = costParts.map((c) => ({ ...c, value: r2(c.value - (share[c.label] ?? 0)) }));
  return {
    start: { label: "List price", value: k.listValue, fill: "var(--chart-3)" },
    steps: [
      ...(k.planDiscounts !== 0 ? [{ label: "Plan and other discounts", value: -k.planDiscounts, fill: PLAN_FILL }] : []),
      ...(k.coupons !== 0 ? [{ label: "Coupons", value: -k.coupons, fill: COUPON_FILL }] : []),
      ...(Math.abs(shortfall) >= 1 ? [{ label: "Part paid and refunds", value: -shortfall, fill: SHORT_FILL }] : []),
      { label: "Revenue", value: k.revenue, total: true },
      ...(freeCost !== 0 ? [{ label: `Free tiffins (${free!.tiffins})`, value: -freeCost, fill: FREE_FILL }] : []),
      ...parts.filter((c) => c.value !== 0).map((c) => ({ label: c.label, value: -c.value })),
    ],
    end: { label: "Net profit", value: k.profit },
  };
}

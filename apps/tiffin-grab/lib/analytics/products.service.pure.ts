export type ProductStats = {
  totalSelections: number;
  distinctDishes: number;
  /** Orders in scope that have at least one meal selection. */
  ordersWithPicks: number;
  topDish: string | null;
};

export type AddonSale = { name: string; qty: number; amount: number };

export type ProductSale = { size: string; weeks: number; orders: number; revenue: number };

export type PaidTierRow = { tier: string; key: string; payments: number; paid: number };

export type PaidTierDietRow = { tier: string; tierKey: string; diet: string; paid: number };

export const TIER_LABELS: Record<string, string> = {
  budget: "Budget",
  medium: "Medium",
  premium: "Premium",
  custom: "Custom",
};

const TIER_ORDER = ["budget", "medium", "premium", "custom"];

/** Fixed order so a diet keeps its colour across ranges: veg, non-veg, healthy, then the rest A-Z. */
export function dietOrder(a: string, b: string) {
  const rank = (d: string) => {
    const k = d.toLowerCase();
    return /non/.test(k) ? 1 : /veg/.test(k) ? 0 : /health/.test(k) ? 2 : 3;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
}

export function tierOrder(a: string, b: string) {
  const rank = (k: string) => {
    const i = TIER_ORDER.indexOf(k);
    return i < 0 ? TIER_ORDER.length : i;
  };
  return rank(a) - rank(b);
}

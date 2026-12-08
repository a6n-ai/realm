/** A duration discount: pct is percent x100 (1000 = 10%). Pure, so the New order form previews the server's price. */
export type DiscountRule = { label: string; minDays: number; pct: number };

/** The best rule the order's length reaches; rules never stack. */
export function bestDiscount(rules: readonly DiscountRule[], days: number): DiscountRule | null {
  let best: DiscountRule | null = null;
  for (const r of rules) if (days >= r.minDays && r.pct > (best?.pct ?? 0)) best = r;
  return best;
}

/** Fils in, fils out. The discount rounds to the nearest fils. */
export function priceOrder(pricePerDay: number, days: number, rules: readonly DiscountRule[]) {
  const gross = pricePerDay * days;
  const rule = bestDiscount(rules, days);
  const discount = rule ? Math.round((gross * rule.pct) / 10_000) : 0;
  return { gross, discountPct: rule?.pct ?? 0, discountLabel: rule?.label ?? null, discount, total: gross - discount };
}

export const pctText = (pct: number) => `${(pct / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

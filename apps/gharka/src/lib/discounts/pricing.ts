import { applicableRules } from "@foundry/discounts/applicable";
import type { DiscountKind } from "./schemas";

/** pct is percent x100 (1000 = 10%); amount is fils off each delivery day. Pure, so the New order form previews the server's price. */
export type DiscountRule = { label: string; kind?: DiscountKind; targetId?: string | null; minDays: number; pct: number; amount?: number | null };
export type PriceContext = {
  frequencyId?: string;
  mealSizeId?: string;
  /** The most all rules together may take off, percent x100. */
  maxPct?: number | null;
};

/** Fils in, fils out. One discount of each kind applies (the highest tier reached, then the biggest), the kinds add up, the cap limits the total. */
export function priceOrder(pricePerDay: number, days: number, rules: readonly DiscountRule[], ctx: PriceContext = {}) {
  const gross = pricePerDay * days;
  const matched = applicableRules(
    // An order with no frequency has none to reward.
    rules.filter((r) => r.kind !== "delivery" || ctx.frequencyId).map((r, i) => ({
      key: String(i),
      name: r.label,
      kind: r.kind ?? "duration",
      targetKey: r.targetId ?? null,
      minTiffins: r.minDays || null,
      percent: r.pct,
      amount: r.amount ?? null,
    })),
    { targets: { delivery: ctx.frequencyId, meal_size: ctx.mealSizeId }, weeks: 0, eatingDays: 0, tiffins: days },
  );
  // A rule for every target and one for this target are the same kind: the customer gets the bigger.
  const worth = (r: (typeof matched)[number]) => (gross * r.percent) / 10_000 + Math.min(r.amount ?? 0, pricePerDay) * days;
  const best = new Map<string, (typeof matched)[number]>();
  for (const r of matched) if (!best.has(r.kind) || worth(r) > worth(best.get(r.kind)!)) best.set(r.kind, r);
  const met = [...best.values()];
  const cap = ctx.maxPct ?? 10_000;
  // Percents stay x100 and are summed before the one rounding, so no float drift.
  const percents = Math.round((gross * met.reduce((sum, r) => sum + r.percent, 0)) / 10_000);
  const flat = met.filter((r) => r.amount).reduce((sum, r) => sum + Math.min(r.amount!, pricePerDay) * days, 0);
  const discount = Math.min(percents + flat, Math.floor((gross * cap) / 10_000), gross);
  return {
    gross,
    discount,
    // The effective share, since money off has no percent of its own.
    discountPct: gross ? Math.round((discount * 10_000) / gross) : 0,
    discountLabel: discount ? met.map((r) => r.name).join(" + ") : null,
    total: gross - discount,
  };
}

export const pctText = (pct: number) => `${(pct / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

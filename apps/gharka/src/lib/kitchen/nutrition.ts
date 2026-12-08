// Nutrition and food cost are always computed from recipe lines, never stored.
// Stored units (see src/db/tables.ts): macros per 100 g x10, grams x10, buy price fils/kg, yield x1000.

export const TIERS = ["S", "M", "L"] as const;
export type Tier = (typeof TIERS)[number];

export type IngredientMacros = { kcal: number; protein: number; carbs: number; fat: number; fibre: number; buyPerKg: number; yield: number };
export type Line = { gramsS: number; gramsM: number; gramsL: number; ingredient: IngredientMacros };
export type Totals = { kcal: number; protein: number; carbs: number; fat: number; fibre: number; costAed: number };

const gramsFor = (l: Line, tier: Tier) => (tier === "S" ? l.gramsS : tier === "M" ? l.gramsM : l.gramsL) / 10;

/** AED per 100 g as served: the raw price per 100 g, divided by how much of it survives cooking. */
export const costPer100gServed = (i: Pick<IngredientMacros, "buyPerKg" | "yield">) => i.buyPerKg / 100 / 10 / (i.yield / 1000);

/** Totals for one dish (or a whole day of dishes) at a tier, in real units: kcal, grams, AED. */
export function totals(lines: readonly Line[], tier: Tier): Totals {
  const t: Totals = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0, costAed: 0 };
  for (const l of lines) {
    const f = gramsFor(l, tier) / 100;
    const i = l.ingredient;
    t.kcal += (f * i.kcal) / 10;
    t.protein += (f * i.protein) / 10;
    t.carbs += (f * i.carbs) / 10;
    t.fat += (f * i.fat) / 10;
    t.fibre += (f * i.fibre) / 10;
    t.costAed += f * costPer100gServed(i);
  }
  return t;
}

export const round = (n: number, dp = 0) => Math.round(n * 10 ** dp) / 10 ** dp;

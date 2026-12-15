// Nutrition and food cost are always computed from recipe lines, never stored.
// Stored units (see src/db/tables.ts): macros per 100 g x10, grams x10, buy price fils/kg, yield x1000.


export type IngredientMacros = { kcal: number; protein: number; carbs: number; fat: number; fibre: number; buyPerKg: number; yield: number };
/** One recipe line: the grams of one serving (the recipe's Medium grams), x10. */
export type Line = { gramsM: number; ingredient: IngredientMacros };
export type Totals = { kcal: number; protein: number; carbs: number; fat: number; fibre: number; costAed: number };

/** Servings in a meal size item: its GU times the servings in one GU, both stored in hundredths. */
export const servingsOf = (tuAmount: number, tuUnitSize: number) => (tuAmount * tuUnitSize) / 10_000;
/** The Portions formula: the recipe's Medium grams x tuAmount x tuUnitSize. */
export const portionGrams = (mediumGrams: number, tuAmount: number, tuUnitSize: number) => mediumGrams * servingsOf(tuAmount, tuUnitSize);

/** A meal's calorie range: per item, the lightest and heaviest dish (kcal of one serving) times its servings. */
export function calorieRange(items: readonly { servings: number; kcal: readonly number[] }[]): [number, number] {
  const sum = (pick: (...n: number[]) => number) => Math.round(items.reduce((t, i) => t + (i.kcal.length ? pick(...i.kcal) * i.servings : 0), 0));
  return [sum(Math.min), sum(Math.max)];
}

export const kcalRangeText = ([min, max]: readonly [number, number]) => {
  const n = (v: number) => v.toLocaleString("en-GB");
  return min === max ? `${n(min)} kcal` : `${n(min)} to ${n(max)} kcal`;
};

/** True when a day's range strays more than 10% from the plan's target. A range of 0 means no recipes, so there is nothing to judge. */
export const kcalOutsideTarget = ([min, max]: readonly [number, number], target: number | null) =>
  Boolean(target && max > 0 && (min < target * 0.9 || max > target * 1.1));

/** AED per 100 g as served: the raw price per 100 g, divided by how much of it survives cooking. */
export const costPer100gServed = (i: Pick<IngredientMacros, "buyPerKg" | "yield">) => i.buyPerKg / 100 / 10 / (i.yield / 1000);

/** Totals for one dish (or a whole day of dishes) at a number of servings, in real units: kcal, grams, AED. */
export function totals(lines: readonly Line[], servings = 1): Totals {
  const t: Totals = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0, costAed: 0 };
  for (const l of lines) {
    const f = ((l.gramsM / 10) * servings) / 100;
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

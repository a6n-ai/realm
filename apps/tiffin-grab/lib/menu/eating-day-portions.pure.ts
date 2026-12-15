import { isCountCategory, type TuCategory } from "./format-tu";
import { portionsByCategory, type MealSizeItemRow, type PortionSwap } from "./pick-size";

export type PortionsByDate = Record<string, Record<string, (string | null)[]>>;

export type EatingDayForPortions = { date: string; appliedSwaps: PortionSwap[] };

export type PlanCategoryForPortions = {
  key: string;
  tuUnitType: "weight" | "count";
  tuUnitSize: string | number;
  tuUnitLabel: string;
  selectable: boolean;
};

export function buildPortionsAfterSwaps(
  swapped: EatingDayForPortions[],
  sizeItems: MealSizeItemRow[],
  addonItems: MealSizeItemRow[],
  planCats: PlanCategoryForPortions[],
): PortionsByDate {
  const items = [...sizeItems, ...addonItems];
  const tu = new Map<string, TuCategory>(planCats.map((c) => [c.key, {
    tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel, selectable: c.selectable,
  }]));
  // A folded total (roti) shows the meal's own count: its add-on (3 extra roti) is a tile of its own.
  const folded = new Set(addonItems.map((a) => a.category).filter((c) => isCountCategory(tu.get(c))));
  return Object.fromEntries(swapped.map((e) => {
    const all = portionsByCategory(items, tu, e.appliedSwaps);
    const meal = folded.size ? portionsByCategory(sizeItems, tu, e.appliedSwaps) : all;
    return [e.date, Object.fromEntries([...all].map(([c, p]) => [c, folded.has(c) ? (meal.get(c) ?? []) : p]))];
  }));
}

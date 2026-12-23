import { type TuCategory } from "@/lib/menu/format-tu";
import { ADDON_SORT_BASE } from "@/lib/menu/grid-types";
import { slotRowsAfterSwaps, type MealSizeItemRow, type PortionSwap } from "@/lib/menu/pick-size";

export type FoodCostDay = {
  foodCost: number;
  tiffinsWithoutRate: number;
  unratedCategories: string[];
  freeFood: number;
  freeTiffins: number;
};

/** One tiffin's picks for one eating day: the meal's rows plus add-on rows, folded through that day's swaps like the kitchen sheet. */
export function deliveryPicks<Id extends bigint | string = bigint>(input: {
  items: (MealSizeItemRow & { planId: Id })[];
  swaps: PortionSwap[];
  addons: { category: string; planId: Id; tuAmount: number; qty: number }[];
  orderPlanId: Id;
  categoriesByKey: Map<string, TuCategory>;
}): { category: string; planId: Id; tu: number | null }[] {
  const { items, swaps, addons, orderPlanId, categoriesByKey } = input;
  const mealPlans = new Map<string, Id[]>();
  for (const item of items.toSorted((a, b) => a.sortOrder - b.sortOrder)) {
    const list = mealPlans.get(item.category) ?? [];
    list.push(item.planId);
    mealPlans.set(item.category, list);
  }

  const addonRows = addons.flatMap((a) => Array.from({ length: a.qty }, () => a));
  const rows = [
    ...items,
    ...addonRows.map((a, i) => ({
      category: a.category,
      planId: a.planId,
      tuAmount: a.tuAmount,
      sortOrder: ADDON_SORT_BASE + i,
    })),
  ].sort((a, b) => a.sortOrder - b.sortOrder);
  const rowPlans = new Map<string, Id[]>();
  for (const row of rows) {
    const list = rowPlans.get(row.category) ?? [];
    list.push(row.planId);
    rowPlans.set(row.category, list);
  }

  const picks: { category: string; planId: Id; tu: number | null }[] = [];
  for (const [category, slots] of slotRowsAfterSwaps(rows, swaps, categoriesByKey)) {
    for (const slot of slots) {
      // A received slot has no source row: it is priced on the meal's first item of its category, else the order's plan.
      const planId = slot.row == null ? (mealPlans.get(category)?.[0] ?? orderPlanId) : rowPlans.get(category)![slot.row]!;
      picks.push({ category, planId, tu: slot.value });
    }
  }
  return picks;
}

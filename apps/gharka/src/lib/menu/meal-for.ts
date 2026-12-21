// What an order gets on a date. Pure, so the release check, the week screen and the kitchen list agree.
import { vegCheck } from "../catalog/veg";
import { portionGrams, round } from "../kitchen/nutrition";

/** One dish on a day's menu. */
export type MenuDish = { dishId: string; category: string; position: number; isDefault: boolean; active: boolean; veg: boolean; planIds: readonly string[] };
export type MealPlan = { id: string; vegOnly: boolean };
export type MealItem = { category: string; tuAmount: number; tuUnitSize: number };

/** The dishes of a category this plan may have, in menu order. */
export function allowedDishes<T extends MenuDish>(dishes: readonly T[], plan: MealPlan, category: string): T[] {
  const usable = dishes.filter((d) => d.active && d.planIds.includes(plan.id) && vegCheck(plan.vegOnly, d.veg).ok).sort((a, b) => a.position - b.position);
  const own = usable.filter((d) => d.category === category);
  if (own.length) return own;
  // A past week is keyed by the meal times the category had then: `curry` against `curry@dinner`, or the reverse.
  const old = usable.filter((d) => base(d.category) === base(category) && d.category.includes("@") !== category.includes("@"));
  return old.filter((d, n) => old.findIndex((x) => x.dishId === d.dishId) === n);
}

const base = (key: string) => key.split("@")[0];

/** The customer's choice while the plan may still have it, else the day's default, else the first allowed. */
export function pickDish<T extends MenuDish>(dishes: readonly T[], plan: MealPlan, category: string, choice?: string): T | null {
  const allowed = allowedDishes(dishes, plan, category);
  return allowed.find((d) => d.dishId === choice) ?? allowed.find((d) => d.isDefault) ?? allowed[0] ?? null;
}

/** One entry per meal size item; `mediumGrams` is the dish's one serving for this plan. */
export function mealFor<I extends MealItem, T extends MenuDish>(plan: MealPlan, items: readonly I[], dishes: readonly T[], mediumGrams: (dishId: string) => number, choices?: ReadonlyMap<string, string>) {
  return items.map((item) => {
    const dish = pickDish(dishes, plan, item.category, choices?.get(item.category) ?? choices?.get(base(item.category)));
    return { item, dish, grams: dish ? round(portionGrams(mediumGrams(dish.dishId), item.tuAmount, item.tuUnitSize), 1) : 0 };
  });
}

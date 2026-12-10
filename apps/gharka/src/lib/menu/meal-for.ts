// What an order gets on a date. Pure, so the release check, the week screen and the kitchen list agree.
import { vegCheck } from "../catalog/veg";
import { portionGrams, round } from "../kitchen/nutrition";

/** One dish on a day's menu. */
export type MenuDish = { dishId: string; category: string; position: number; isDefault: boolean; active: boolean; veg: boolean; planIds: readonly string[] };
export type MealPlan = { id: string; vegOnly: boolean };
export type MealItem = { category: string; tuAmount: number; tuUnitSize: number };

/** The day's default for the category if the plan may have it, otherwise the first it may have. */
export function pickDish<T extends MenuDish>(dishes: readonly T[], plan: MealPlan, category: string): T | null {
  const allowed = dishes
    .filter((d) => d.category === category && d.active && d.planIds.includes(plan.id) && vegCheck(plan.vegOnly, d.veg).ok)
    .sort((a, b) => a.position - b.position);
  return allowed.find((d) => d.isDefault) ?? allowed[0] ?? null;
}

/** One entry per meal size item; `mediumGrams` is the dish's one serving for this plan. */
export function mealFor<I extends MealItem, T extends MenuDish>(plan: MealPlan, items: readonly I[], dishes: readonly T[], mediumGrams: (dishId: string) => number) {
  return items.map((item) => {
    const dish = pickDish(dishes, plan, item.category);
    return { item, dish, grams: dish ? round(portionGrams(mediumGrams(dish.dishId), item.tuAmount, item.tuUnitSize), 1) : 0 };
  });
}

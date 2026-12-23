import { MIN_LINES } from "../kitchen/dish-insight";

export type DishRecipes = Record<string, { kcal: number; lines: number }>;

/** What the offered plans' recipes say about a dish: its calorie span (one Medium serving) and the plan keys with no recipe or too few lines. */
export function recipeSummary(planKeys: string[], recipes: DishRecipes) {
  const own = planKeys.flatMap((k) => (recipes[k] ? [recipes[k]] : []));
  const kcal = own.map((x) => x.kcal);
  return {
    kcalRange: kcal.length ? ([Math.min(...kcal), Math.max(...kcal)] as [number, number]) : null,
    missing: planKeys.filter((k) => !recipes[k]),
    short: planKeys.filter((k) => recipes[k] && recipes[k].lines < MIN_LINES),
  };
}

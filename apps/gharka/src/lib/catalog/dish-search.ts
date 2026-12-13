// Runs in the browser and on the server: no database imports here.
type Searchable = {
  name: string;
  ingredients: string[];
  planIngredients?: Record<string, string[]>;
  planKeys: string[];
  veg: boolean;
  category: string;
  /** Plan key to [kcal, protein g] for one medium serving. */
  nutrition: Record<string, [number, number]>;
};

export type DishFilters = { q?: string; plan?: string; meal?: string; veg?: boolean };

/** What the dish holds on one plan; with no plan, on any. */
export const ingredientsFor = (d: Pick<Searchable, "ingredients" | "planIngredients">, plan?: string) => (plan && d.planIngredients?.[plan]) || d.ingredients;

/** Every word has to be in the name or in an ingredient, in any order. */
export function matchesDish(d: Searchable, { q = "", plan, meal, veg }: DishFilters) {
  if ((plan && !d.planKeys.includes(plan)) || (meal && d.category !== meal) || (veg && !d.veg)) return false;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [d.name, ...ingredientsFor(d, plan)].join("\n").toLowerCase();
  return words.every((w) => text.includes(w));
}

/** One plan's figures, or the spread across the dish's plans. Empty when no recipe says. */
export function nutritionText(d: Pick<Searchable, "nutrition">, plan?: string) {
  const own = plan ? d.nutrition[plan] : undefined;
  if (own) return `${own[0]} kcal, ${own[1]} g protein`;
  const kcal = plan ? [] : Object.values(d.nutrition).map((n) => n[0]);
  if (!kcal.length) return "";
  const [min, max] = [Math.min(...kcal), Math.max(...kcal)];
  return min === max ? `${min} kcal` : `${min} to ${max} kcal`;
}

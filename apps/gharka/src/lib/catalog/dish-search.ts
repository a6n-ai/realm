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

type Listed = Searchable & { categoryLabel: string; region: string | null };

export type Section<T> = {
  key: string;
  label: string;
  /** How many dishes of this meal the filters leave; `dishes` holds the ones on this page. */
  total: number;
  veg: number;
  regions: [string, number][];
  kcal?: [number, number];
  dishes: T[];
};

export const PAGE_SIZE = 24;
export const PREVIEW = 8;

export function byCategory<T extends { category: string; categoryLabel: string }>(dishes: T[]) {
  const groups = new Map<string, { key: string; label: string; dishes: T[] }>();
  for (const d of dishes) {
    const g = groups.get(d.category) ?? { key: d.category, label: d.categoryLabel, dishes: [] };
    g.dishes.push(d);
    groups.set(d.category, g);
  }
  return [...groups.values()];
}

/**
 * What one screen of the list holds. With no search and no meal picked it is a few dishes of every meal;
 * otherwise every match, cut into pages. `dishes` must already be in meal order.
 */
export function browseDishes<T extends Listed>(dishes: T[], filters: DishFilters & { page?: number }) {
  const { q, plan, meal, page = 1 } = filters;
  const found = dishes.filter((d) => matchesDish(d, filters));
  const overview = !q?.trim() && !meal;
  const pages = overview ? 1 : Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const at = Math.min(page, pages);
  const sections: Section<T>[] = [];
  let offset = 0;
  for (const { key, label, dishes: all } of byCategory(found)) {
    const from = overview ? 0 : (at - 1) * PAGE_SIZE - offset;
    const to = overview ? PREVIEW : from + PAGE_SIZE;
    offset += all.length;
    const shown = all.slice(Math.max(0, from), Math.max(0, to));
    if (!shown.length) continue;
    const regions = new Map<string, number>();
    for (const d of all) if (d.region) regions.set(d.region, (regions.get(d.region) ?? 0) + 1);
    const kcal = all.flatMap((d) => (plan ? (d.nutrition[plan] ? [d.nutrition[plan][0]] : []) : Object.values(d.nutrition).map((n) => n[0])));
    sections.push({
      key,
      label,
      total: all.length,
      veg: all.filter((d) => d.veg).length,
      regions: [...regions].sort((a, b) => b[1] - a[1]),
      kcal: kcal.length ? [Math.min(...kcal), Math.max(...kcal)] : undefined,
      dishes: shown,
    });
  }
  return { total: found.length, page: at, pages, overview, sections };
}

/** The line under a section heading: how many, how many are vegetarian, from where, and the calories. */
export function sectionText({ total, veg, regions, kcal }: Omit<Section<unknown>, "dishes" | "key" | "label">) {
  const count = `${total} ${total === 1 ? "dish" : "dishes"}`;
  const diet = veg === total ? "all vegetarian" : veg === 0 ? "none vegetarian" : `${veg} vegetarian`;
  const from = regions.map(([name, n]) => `${n} ${name}`).join(", ");
  const range = kcal ? (kcal[0] === kcal[1] ? `${kcal[0]} kcal a serving` : `${kcal[0]} to ${kcal[1]} kcal a serving`) : "";
  return [`${count}, ${diet}`, from, range].filter(Boolean).join(". ") + ".";
}

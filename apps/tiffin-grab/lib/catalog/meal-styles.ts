import { listableMealSizes, type CatalogMealStyle, type ClientCatalogSnapshot } from "./types";

/** The style of a size that names none, so every size made before styles existed is a tiffin. */
export const DEFAULT_MEAL_STYLE = "tiffins";
const BUILT_IN = { key: DEFAULT_MEAL_STYLE, name: "Tiffins", description: null, icon: null, deliveryDays: null, active: true };

export const mealStyleOf = (size: { mealStyle?: string | null }): string => size.mealStyle || DEFAULT_MEAL_STYLE;

/** A style with its own delivery days is offered only its own option, and no one else is offered that. No size picked yet = shared options. */
export const styleOptionFits = (option: { mealStyle?: string | null }, size: { mealStyle?: string | null; ownDelivery?: boolean } | undefined): boolean =>
  (option.mealStyle ?? null) === (size?.ownDelivery ? mealStyleOf(size) : null);

export const STYLE_OPTION_MESSAGE = "That delivery option isn't available for this meal";

/** Tiffins leads even before staff add a row for it; a row with that key replaces it (to rename, reorder or switch it off). */
export function withDefaultStyle<T extends { key: string }>(rows: T[]): (T | typeof BUILT_IN)[] {
  return rows.some((r) => r.key === DEFAULT_MEAL_STYLE) ? rows : [BUILT_IN, ...rows];
}

/** The styles a plan has something to sell in, in staff order. */
export function mealStylesFor(catalog: Pick<ClientCatalogSnapshot, "mealSizes" | "mealStyles">, planKey: string | null, trials: boolean): CatalogMealStyle[] {
  const sold = new Set(listableMealSizes(catalog.mealSizes).filter((m) => m.planKey === planKey && (trials || !m.trial)).map(mealStyleOf));
  return (catalog.mealStyles ?? []).filter((s) => sold.has(s.key));
}

/** The section row under a diet: its size-card styles plus the weekly sections (`open`) that sell a plan for it. */
export function dietStyles(catalog: Pick<ClientCatalogSnapshot, "mealSizes" | "mealStyles" | "plans">, planKey: string | null, trials: boolean, open: readonly string[]): CatalogMealStyle[] {
  const shown = new Set(mealStylesFor(catalog, planKey, trials).map((s) => s.key));
  for (const p of catalog.plans) if (p.mealStyle && p.dietPlanKey === planKey && open.includes(p.mealStyle)) shown.add(p.mealStyle);
  return (catalog.mealStyles ?? []).filter((s) => shown.has(s.key));
}

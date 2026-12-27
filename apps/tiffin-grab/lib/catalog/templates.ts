import type { Ordering, PlanType } from "@/db/schema/enums";
import type { Brand } from "@/lib/brand";

// What a food category's template means. Code reads these keys instead of comparing the template name.
export type Template = {
  label: string;
  weekStartDay: "mon" | "sun";
  site: Brand;
  hostPrefix: string | null;
  listedOnMainSite: boolean;
  ordering: Ordering;
  /** Singular; unitCount adds the "s". */
  unit: string;
  defaultMinPerWeek: number | null;
  defaultMaxPerWeek: number | null;
  maxWeeksPerDelivery: number | null;
};

export const TEMPLATES = {
  tiffin: {
    label: "Indian style (Monday weeks)", weekStartDay: "mon", site: "tiffingrab", hostPrefix: null, listedOnMainSite: true,
    ordering: "days", unit: "tiffin", defaultMinPerWeek: null, defaultMaxPerWeek: null, maxWeeksPerDelivery: null,
  },
  healthy: {
    // Cast keeps "sun" in the lookup type: no template starts on Sunday today, and TS would reject the readers' checks.
    label: "Health style (Monday weeks)", weekStartDay: "mon" as Template["weekStartDay"], site: "healthgrab", hostPrefix: "health", listedOnMainSite: false,
    ordering: "quantity", unit: "meal", defaultMinPerWeek: 2, defaultMaxPerWeek: 14, maxWeeksPerDelivery: 2,
  },
} satisfies Record<PlanType, Template>;

/** "Bowls" -> "bowl". Names a plain "s" does not pluralise ("Lunches", "Curries") read as "meal". */
export function styleUnit(name: string): string {
  const n = name.trim().toLowerCase();
  return /[a-z]s$/.test(n) && !/(ss|ies|[sxz]es|[cs]hes)$/.test(n) ? n.slice(0, -1) : "meal";
}

/** Most weeks of meals one delivery of a by-quantity plan may hold: the category's own, else the Health default. */
export const weeksCap = (own: number | null | undefined): number => own ?? TEMPLATES.healthy.maxWeeksPerDelivery;

/** What a food category means. A meal style's own category (a weekly section) keeps its template's site and brand but sells by the week. */
export function templateOf(category: {
  template: PlanType; name?: string; mealStyle?: string | null; unitLabel?: string | null; maxWeeksPerDelivery?: number | null;
}): Template {
  const base: Template = TEMPLATES[category.template];
  if (!category.mealStyle) return base;
  const { ordering, defaultMinPerWeek, defaultMaxPerWeek } = TEMPLATES.healthy;
  return {
    ...base, listedOnMainSite: false, ordering, defaultMinPerWeek, defaultMaxPerWeek,
    unit: category.unitLabel || styleUnit(category.name ?? ""),
    maxWeeksPerDelivery: weeksCap(category.maxWeeksPerDelivery),
  };
}

/** Each limit: the category's own, else the template default, else the app-wide one (days ordering). */
export function weeklyLimits(
  category: { minUnitsPerWeek: number | null; maxUnitsPerWeek: number | null },
  template: Template,
  app: { minTiffinsPerWeek: number; maxTiffinsPerWeek: number },
): { min: number; max: number } {
  return {
    min: category.minUnitsPerWeek ?? template.defaultMinPerWeek ?? app.minTiffinsPerWeek,
    max: category.maxUnitsPerWeek ?? template.defaultMaxPerWeek ?? app.maxTiffinsPerWeek,
  };
}

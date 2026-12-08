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
  unit: "tiffin" | "meal";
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

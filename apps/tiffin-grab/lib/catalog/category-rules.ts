import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import type { Ordering, PlanType } from "@/db/schema/enums";
import { TEMPLATES, weeklyLimits } from "./templates";
import type { CatalogSnapshot } from "./types";

export type CategoryRules = {
  key: string;
  template: PlanType;
  ordering: Ordering;
  unit: "tiffin" | "meal";
  weekStartDay: "mon" | "sun";
  limits: { min: number; max: number };
  /** null: the shared delivery charge applies. */
  baseDeliveryCharge: number | null;
};

/** One lookup for what a food category means, shared by the server and the client (no server imports). */
export function categoryRules(
  snapshot: Pick<CatalogSnapshot, "foodCategories" | "minTiffinsPerWeek" | "maxTiffinsPerWeek">,
  foodCategory: string,
): CategoryRules {
  const entry = snapshot.foodCategories?.find((c) => c.key === foodCategory);
  // A snapshot cached before categories carried rules, or an unknown key, reads as Indian.
  const template = entry?.template ?? "tiffin";
  const t = TEMPLATES[template];
  return {
    key: foodCategory,
    template,
    ordering: t.ordering,
    unit: t.unit,
    weekStartDay: t.weekStartDay,
    limits: weeklyLimits(entry ?? { minUnitsPerWeek: null, maxUnitsPerWeek: null }, t, {
      minTiffinsPerWeek: snapshot.minTiffinsPerWeek ?? APP_DEFAULTS.minTiffinsPerWeek,
      maxTiffinsPerWeek: snapshot.maxTiffinsPerWeek ?? APP_DEFAULTS.maxTiffinsPerWeek,
    }),
    baseDeliveryCharge: entry?.baseDeliveryCharge ?? null,
  };
}

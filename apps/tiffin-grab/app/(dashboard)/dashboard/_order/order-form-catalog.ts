import { ofCategory, hasEatingTiers, savePct } from "@/lib/pricing/discounts";
import { listableMealSizes, mealSizeAddons } from "@/lib/catalog/types";
import type { loadCatalogSnapshot } from "@/lib/wire/public-site.d1";
import { categoryRules } from "@/lib/catalog/category-rules";

export function orderFormCatalog(catalog: Awaited<ReturnType<typeof loadCatalogSnapshot>>) {
  return {
    foodCategories: catalog.foodCategories?.map((c) => categoryRules(catalog, c.key)),
    plans: catalog.plans.map((p) => ({ key: p.key, name: p.name, planType: p.planType, foodCategory: p.foodCategory })),
    mealSizes: listableMealSizes(catalog.mealSizes).map((m) => ({ id: m.publicId, name: m.name, diet: m.planKey, trial: m.trial, servesWeekends: m.servesWeekends, allowedDays: m.allowedDays ?? null, mealStyle: m.mealStyle, ownDelivery: m.ownDelivery, addons: m.trial ? [] : mealSizeAddons(catalog) })),
    frequencies: catalog.frequencies.map((f) => ({ key: f.key, name: f.name, foodCategory: f.foodCategory, mealStyle: f.mealStyle, weekdays: f.weekdays, savePct: savePct(ofCategory(catalog.discounts, f.foodCategory), "delivery", f.publicId, 0, catalog.maxDiscountPct), tiered: hasEatingTiers(ofCategory(catalog.discounts, f.foodCategory), f.publicId) })),
    minTiffinsPerWeek: catalog.minTiffinsPerWeek,
    timezone: catalog.timezone,
    cutoffHour: catalog.cutoffHour,
    weeklyCutoffs: catalog.weeklyCutoffs,
    maxTiffinsPerWeek: catalog.maxTiffinsPerWeek,
    durations: catalog.durations.map((d) => ({
      weeks: d.weeks,
      savePct: savePct(ofCategory(catalog.discounts), "duration", d.publicId, d.weeks, catalog.maxDiscountPct),
      // Per food category, for a form that serves more than one; `savePct` above stays the Indian figure.
      savePctByCategory: Object.fromEntries((catalog.foodCategories ?? []).map((c) => [c.key, savePct(ofCategory(catalog.discounts, c.key), "duration", d.publicId, d.weeks, catalog.maxDiscountPct)])),
    })),
  };
}

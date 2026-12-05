"use server";

import { ofCategory, hasEatingTiers, savePct } from "@/lib/pricing/discounts";
import { eq } from "drizzle-orm";
import type { Country as CountryCode } from "react-phone-number-input";
import { db } from "@/db/client";
import { deliveryZones } from "@/db/schema";
import { requirePermission } from "@/lib/auth/guards";
import { getAppSettings } from "@/lib/settings";
import { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { listableMealSizes, mealSizeAddons } from "@/lib/catalog/types";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import type { ZoneLike } from "@/lib/catalog/postal";

export type QuickAddSource = { key: string; label: string; subs: { key: string; label: string }[] };
export type QuickAddCatalog = {
  plans: { key: string; name: string }[];
  mealSizes: { id: string; name: string; diet: string; trial?: boolean }[];
  frequencies: { key: string; name: string; foodCategory: string; weekdays?: string[] | null; savePct?: number; tiered?: boolean }[];
  minTiffinsPerWeek?: number;
  timezone?: string;
  cutoffHour?: number;
  maxTiffinsPerWeek?: number;
  durations: { weeks: number }[];
};
export type QuickAddData = {
  defaultCountry: CountryCode;
  timezone: string;
  currency: string;
  sources: QuickAddSource[];
  zones: ZoneLike[];
  catalog: QuickAddCatalog;
  enabledSlots: { key: string; label: string }[];
  categories: { key: string; label: string }[];
};

// The full data bundle every add-popup needs. Staff-only. Fetched lazily by the
// header quick-add provider on first open, then cached client-side — so it never
// taxes a normal page render. Also the single source the order/inquiry/customer
// pages could adopt to drop their duplicate loaders.
export async function loadQuickAddData(): Promise<QuickAddData> {
  await requirePermission({ inquiry: ["read"] });

  const [{ defaultCountry, currency, timezone }, sources, zones, catalog, slots, planKeys] = await Promise.all([
    getAppSettings(),
    listActiveLeadSources(),
    db
      .select({ name: deliveryZones.name, postalPrefixes: deliveryZones.postalPrefixes, slotWindow: deliveryZones.slotWindow, active: deliveryZones.active })
      .from(deliveryZones)
      .where(eq(deliveryZones.active, true)),
    loadCatalogSnapshot(),
    dishCategoriesService.enabledCategories(),
    dishCategoriesService.planKeysByCategoryKey(),
  ]);

  return {
    defaultCountry,
    timezone,
    currency,
    sources,
    zones,
    catalog: {
      plans: catalog.plans.map((p) => ({ key: p.key, name: p.name })),
      mealSizes: listableMealSizes(catalog.mealSizes).map((m) => ({ id: m.publicId, name: m.name, diet: m.planKey, trial: m.trial, servesWeekends: m.servesWeekends, allowedDays: m.allowedDays ?? null, addons: m.trial ? [] : mealSizeAddons(catalog) })),
      frequencies: catalog.frequencies.map((f) => ({ key: f.key, name: f.name, foodCategory: f.foodCategory, weekdays: f.weekdays, savePct: savePct(ofCategory(catalog.discounts, f.foodCategory), "delivery", f.publicId, 0, catalog.maxDiscountPct), tiered: hasEatingTiers(ofCategory(catalog.discounts, f.foodCategory), f.publicId) })),
    minTiffinsPerWeek: catalog.minTiffinsPerWeek,
    timezone: catalog.timezone,
    cutoffHour: catalog.cutoffHour,
    maxTiffinsPerWeek: catalog.maxTiffinsPerWeek,
      durations: catalog.durations.map((d) => ({ weeks: d.weeks })),
    },
    enabledSlots: slots.map((s) => ({ key: s.key, label: s.label })),
    categories: slots.map((s) => ({ key: s.key, label: s.label, tuUnitType: s.tuUnitType, tuUnitSize: Number(s.tuUnitSize), tuUnitLabel: s.tuUnitLabel, planKeys: planKeys.get(s.key) ?? [] })),
  };
}

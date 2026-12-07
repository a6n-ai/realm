"use server";

import { orderFormCatalog } from "../_order/order-form-catalog";
import { eq } from "drizzle-orm";
import type { Country as CountryCode } from "react-phone-number-input";
import { db } from "@/db/client";
import { deliveryZones } from "@/db/schema";
import { requirePermission } from "@/lib/auth/guards";
import { getAppSettings } from "@/lib/settings";
import { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import type { ZoneLike } from "@/lib/catalog/postal";

export type QuickAddSource = { key: string; label: string; subs: { key: string; label: string }[] };
export type QuickAddCatalog = Omit<ReturnType<typeof orderFormCatalog>, "durations"> & { durations: { weeks: number }[] };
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
    catalog: { ...orderFormCatalog(catalog), durations: catalog.durations.map((d) => ({ weeks: d.weeks })) },
    enabledSlots: slots.map((s) => ({ key: s.key, label: s.label })),
    categories: slots.map((s) => ({ key: s.key, label: s.label, tuUnitType: s.tuUnitType, tuUnitSize: Number(s.tuUnitSize), tuUnitLabel: s.tuUnitLabel, planKeys: planKeys.get(s.key) ?? [] })),
  };
}

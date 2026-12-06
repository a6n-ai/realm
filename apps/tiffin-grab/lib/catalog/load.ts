import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { and, eq, isNull, gte, or, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { sharedCache } from "@/lib/cache";
import { ValidationError } from "@foundry/commons";
import { buildDealTable } from "@/lib/pricing/deals";
import { mealSizeDiscountFor } from "@/lib/pricing/meal-size-discount";
import { computeCustomPerTiffin } from "@/lib/custom-meal/pricing";
import { loadPricingRows } from "@/lib/custom-meal/pricing-rows";
import {
  addressTags,
  deliveryChargeConfigs,
  deliveryFrequencies,
  deliveryStrategies,
  deliveryStrategyGroups,
  deliveryStrategyConnections,
  deliveryZones,
  discounts,
  dishCategories,
  durationPackages,
  mealSizeItems,
  mealSizes,
  plans,
} from "@/db/schema";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { invalidateDishCategories } from "@/lib/menu/dish-category-ref";
import { foodCategoryRef, invalidateFoodCategories } from "@/lib/catalog/food-category-ref";
import { invalidateMealSizeFacts } from "@/lib/menu/meal-size-facts";
import { invalidatePausePackages } from "@/lib/deliveries/pause-package-cache";
import { invalidateFilterOptions } from "@/lib/list/filter-options-cache";
import { formatTuHuman } from "@/lib/menu/format-tu";
import { getAppSettings } from "@/lib/settings";
import { TEMPLATES } from "./templates";
import { WAIVER_KINDS, type CatalogSnapshot, type WaiverKind } from "./types";
import { revalidatePublicSite } from "@/lib/landing/revalidate-site";
import { ofCategory } from "@/lib/pricing/discounts";

// Global, user-agnostic, rarely-changing catalog data hit by many RSC pages and
// the subscribe hot path. Cache it; catalog admin mutations call
// invalidateCatalogSnapshot(). 60s TTL bounds cross-isolate staleness (each
// Worker isolate holds its own L1 copy).
// Workers: L1 stays 60s per isolate, but KV keeps the snapshot 10 min (evictAll clears it on every admin
// edit). A cold isolate otherwise rebuilt it with ~45 queries whenever traffic paused for over a minute.
const catalogCache = sharedCache("catalog", 60_000, 10 * 60_000);

export async function invalidateCatalogSnapshot(): Promise<void> {
  await catalogCache.evictAll();
  await invalidateDishCategories();
  await invalidateMealSizeFacts();
  await invalidatePausePackages();
  await invalidateFilterOptions();
  await invalidateFoodCategories();
  revalidatePublicSite();
}

// orgId scopes rows to a franchise's own catalog rows plus any row with a null
// organizationId (shared/global catalog, the only kind that has existed so
// far). Omit it (the ~100 existing callers) to keep seeing every row,
// unscoped — unchanged behavior.
export async function loadCatalogSnapshot(orgId?: string | null): Promise<CatalogSnapshot> {
  const key = `snapshot:${orgId ?? "global"}`;
  const cached = await catalogCache.getOrSet(key, () => fetchCatalogSnapshot(orgId));
  // A discount window opened or closed since this copy was built (KV keeps it up to 10 min): prices are stale.
  if (cached.validUntil == null || cached.validUntil > Date.now()) return cached;
  const fresh = await fetchCatalogSnapshot(orgId);
  await catalogCache.set(key, fresh);
  return fresh;
}

export function scopedTo(column: AnyPgColumn, orgId: string | null | undefined): SQL | undefined {
  return orgId ? or(isNull(column), eq(column, orgId)) : undefined;
}

async function fetchCatalogSnapshot(orgId?: string | null): Promise<CatalogSnapshot> {
  const nowMs = Date.now();
  const [
    allPlanRows,
    allMealRows,
    itemRows,
    allFreqRows,
    durRows,
    zoneRows,
    foodCategoryRows,
    categoryRows,
    addonsByCategory,
    settings,
    windowedDiscountRows,
    configRows,
    strategyRows,
    tagRows,
    groupRows,
    connectionRows,
    pricingRows,
  ] = await Promise.all([
    db.select().from(plans).where(and(eq(plans.active, true), scopedTo(plans.organizationId, orgId))),
    db.select().from(mealSizes).where(and(eq(mealSizes.active, true), scopedTo(mealSizes.organizationId, orgId))),
    db.select().from(mealSizeItems).orderBy(mealSizeItems.sortOrder),
    db.select().from(deliveryFrequencies).where(and(eq(deliveryFrequencies.active, true), scopedTo(deliveryFrequencies.organizationId, orgId))),
    db.select().from(durationPackages).where(and(eq(durationPackages.active, true), scopedTo(durationPackages.organizationId, orgId))),
    db.select().from(deliveryZones).where(and(eq(deliveryZones.active, true), scopedTo(deliveryZones.organizationId, orgId))),
    foodCategoryRef({ fresh: true }),
    db.select({ key: dishCategories.key, tuUnitType: dishCategories.tuUnitType, tuUnitSize: dishCategories.tuUnitSize, tuUnitLabel: dishCategories.tuUnitLabel, weekend: dishCategories.weekend, icon: dishCategories.icon }).from(dishCategories),
    dishCategoriesService.addonsByDishCategory(),
    getAppSettings(),
    db.select().from(discounts).where(and(eq(discounts.active, true), scopedTo(discounts.organizationId, orgId), or(isNull(discounts.endsAt), gte(discounts.endsAt, nowMs)))),
    db.select().from(deliveryChargeConfigs).where(scopedTo(deliveryChargeConfigs.organizationId, orgId)).limit(1),
    db.select().from(deliveryStrategies).where(and(eq(deliveryStrategies.active, true), scopedTo(deliveryStrategies.organizationId, orgId))).orderBy(deliveryStrategies.sortOrder, deliveryStrategies.name),
    db.select().from(addressTags).where(and(eq(addressTags.active, true), scopedTo(addressTags.organizationId, orgId))).orderBy(addressTags.sortOrder, addressTags.name),
    db.select().from(deliveryStrategyGroups).where(and(eq(deliveryStrategyGroups.active, true), scopedTo(deliveryStrategyGroups.organizationId, orgId))).orderBy(deliveryStrategyGroups.sortOrder, deliveryStrategyGroups.name),
    db.select().from(deliveryStrategyConnections).where(scopedTo(deliveryStrategyConnections.organizationId, orgId)).orderBy(deliveryStrategyConnections.sortOrder, deliveryStrategyConnections.name),
    loadPricingRows(),
  ]);
  const activeFoodCategories = foodCategoryRows.filter((c) => c.active);
  // A plan or delivery option hides only when its category is known and off; an unknown key reads as live.
  const offKeys = new Set(foodCategoryRows.filter((c) => !c.active).map((c) => c.key));
  const freqRows = allFreqRows.filter((f) => !offKeys.has(f.foodCategory));
  // A strategy is offered only under an active tag; untagged (pre-tag) rows are not.
  const groupPublicIdById = new Map(groupRows.map((g) => [g.id, g.publicId]));
  const publicIdByTarget = new Map<string, string>([
    ...freqRows.map((f) => [`delivery:${f.id}`, f.publicId] as [string, string]),
    ...durRows.map((d) => [`duration:${d.id}`, d.publicId] as [string, string]),
  ]);
  // Not-yet-started rows are fetched too, only to know when this snapshot stops being true.
  const discountRows = windowedDiscountRows.filter((d) => d.startsAt == null || d.startsAt <= nowMs);
  const boundaries = windowedDiscountRows.flatMap((d) => [d.startsAt, d.endsAt]).filter((t): t is number => t != null && t > nowMs);
  const validUntil = boundaries.length ? Math.min(...boundaries) : null;
  const isWaiverKind = (k: string): k is WaiverKind => (WAIVER_KINDS as readonly string[]).includes(k);
  // meal_size rows set list prices below; only delivery/duration rows are additive order discounts.
  const mealSizeDiscountRows = discountRows.filter((d) => d.kind === "meal_size").map((d) => ({ targetId: d.targetId, percent: Number(d.percent), amount: d.amount == null ? null : Number(d.amount), foodCategory: d.foodCategory }));
  const additiveDiscountRows = discountRows.filter((d): d is typeof d & { kind: "delivery" | "duration" } => d.kind === "delivery" || d.kind === "duration");
  const strategyPublicIdById = new Map(strategyRows.map((s) => [s.id, s.publicId]));
  // A strategy waiver whose strategy is inactive/missing is dropped, like a discount's target.
  const waivers = discountRows.flatMap((d) => {
    if (!isWaiverKind(d.kind)) return [];
    const targetPublicId = d.kind === "waiver_strategy" ? (d.targetId == null ? undefined : strategyPublicIdById.get(d.targetId)) : null;
    return targetPublicId === undefined ? [] : [{ key: d.key, name: d.name, kind: d.kind, targetPublicId, percent: Number(d.percent), foodCategory: d.foodCategory }];
  });
  const planRows = allPlanRows.filter((p) => !offKeys.has(p.foodCategory));
  const livePlanIds = new Set(planRows.map((p) => p.id));
  const mealRows = allMealRows.filter((m) => livePlanIds.has(m.planId));
  const slotsByCategory = await Promise.all(activeFoodCategories.map((c) => dishCategoriesService.forFoodCategory(c.key)));
  const slotKeys = Object.fromEntries(activeFoodCategories.map((c, i) => [c.key, slotsByCategory[i].map((s) => s.key)]));
  const weekendCategories = new Set(categoryRows.filter((c) => c.weekend).map((c) => c.key));
  const tuByCategory = new Map(categoryRows.map((c) => [c.key, { tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel }]));
  // Same {key -> label} the customer day view threads into day-detail.tsx —
  // built from slot rows already fetched above, not a new lookup.
  const categoryLabels: Record<string, string> = {};
  for (const s of slotsByCategory.flat()) categoryLabels[s.key] = s.label;
  const categoryIcons = Object.fromEntries(categoryRows.flatMap((c) => (c.icon ? [[c.key, c.icon]] : [])));
  const planKeyById = new Map(planRows.map((p) => [p.id, p.key]));
  const planCategoryById = new Map(planRows.map((p) => [p.id, p.foodCategory]));
  const itemsByMealSize = new Map<bigint, typeof itemRows>();
  for (const item of itemRows) {
    const bucket = itemsByMealSize.get(item.mealSizeId);
    if (bucket) bucket.push(item);
    else itemsByMealSize.set(item.mealSizeId, [item]);
  }
  const activePricing = pricingRows.filter((r) => r.active);
  // Custom sizes are priced live per TU, so a pricing change reaches renewals
  // without rewriting the shared meal_sizes row.
  const customPrice = (m: (typeof mealRows)[number], items: typeof itemRows) => {
    if (!m.custom) return { basePrice: Number(m.basePrice), priceable: true };
    try {
      const basePrice = computeCustomPerTiffin(
        items.map((i) => ({ category: i.category, planKey: planKeyById.get(i.planId) ?? "", tuAmount: Number(i.tuAmount) })),
        activePricing,
      );
      return { basePrice, priceable: true };
    } catch (err) {
      if (err instanceof ValidationError) return { basePrice: Number(m.basePrice), priceable: false };
      throw err;
    }
  };
  const snapshot: Omit<CatalogSnapshot, "deals"> = {
    validUntil,
    foodCategories: activeFoodCategories.map((c) => ({ key: c.key, name: c.name, template: c.template, ordering: TEMPLATES[c.template].ordering, minUnitsPerWeek: c.minUnitsPerWeek, maxUnitsPerWeek: c.maxUnitsPerWeek, baseDeliveryCharge: c.baseDeliveryCharge })),
    plans: planRows.map((p) => ({ id: p.id, publicId: p.publicId, key: p.key, name: p.name, description: p.description, planType: p.planType, foodCategory: p.foodCategory, offeredSlots: slotKeys[p.foodCategory] ?? [], allowedStartDays: p.allowedStartDays })),
    mealSizes: mealRows.map((m) => {
      const priced = customPrice(m, itemsByMealSize.get(m.id) ?? []);
      return {
        id: m.id, publicId: m.publicId, key: m.key, name: m.name, description: m.description, planId: m.planId, planKey: planKeyById.get(m.planId)!, tier: m.tier, components: m.components,
        items: (itemsByMealSize.get(m.id) ?? []).map((i) => {
          const tuAmount = Number(i.tuAmount);
          const cat = tuByCategory.get(i.category) ?? null;
          return {
            name: i.name, category: i.category, tuAmount, planKey: planKeyById.get(i.planId),
            maxTuAmount: i.maxTuAmount == null ? null : Number(i.maxTuAmount),
            portion: cat == null ? null : formatTuHuman(cat, tuAmount),
          };
        }),
        kcalMin: m.kcalMin, kcalMax: m.kcalMax, proteinG: m.proteinG, carbsG: m.carbsG, fatG: m.fatG,
        basePrice: priced.basePrice,
        ...mealSizeDiscountFor(m.id, priced.basePrice, ofCategory(mealSizeDiscountRows, planCategoryById.get(m.planId))),
        trial: m.trial,
        custom: m.custom,
        priceable: priced.priceable,
        servesWeekends: (itemsByMealSize.get(m.id) ?? []).some((i) => weekendCategories.has(i.category)),
        allowedDays: m.allowedDays?.length ? (m.allowedDays as DayOfWeek[]) : null,
      };
    }),
    frequencies: freqRows.map((f) => ({ id: f.id, publicId: f.publicId, key: f.key, name: f.name, daysPerWeek: f.daysPerWeek, weekdays: f.weekdays, foodCategory: f.foodCategory })),
    durations: durRows.map((d) => ({ id: d.id, publicId: d.publicId, weeks: d.weeks })),
    zones: zoneRows.map((z) => ({ id: z.id, publicId: z.publicId, name: z.name, radiusKm: z.radiusKm == null ? null : Number(z.radiusKm), postalPrefixes: z.postalPrefixes, slotWindow: z.slotWindow, active: z.active, lat: z.lat == null ? null : Number(z.lat), lng: z.lng == null ? null : Number(z.lng) })),
    categoryLabels,
    categoryIcons,
    // Same human portion as meal items ("2 roti", "8oz"), so qty 2 reads as what's actually added.
    addonsByCategory: Object.fromEntries(
      [...addonsByCategory].map(([key, list]) => [key, list.map((a) => {
        const cat = tuByCategory.get(a.category) ?? null;
        return { ...a, portion: cat == null ? null : formatTuHuman(cat, a.tuAmount) };
      })]),
    ),
    minTiffinsPerWeek: settings.minTiffinsPerWeek,
    timezone: settings.timezone,
    cutoffHour: settings.cutoffHour,
    maxTiffinsPerWeek: settings.maxTiffinsPerWeek,
    // A row whose target is inactive/missing is dropped rather than widened to "all".
    discounts: additiveDiscountRows.flatMap((d) => {
      const targetPublicId = d.targetId == null ? null : publicIdByTarget.get(`${d.kind}:${d.targetId}`) ?? undefined;
      return targetPublicId === undefined ? [] : [{ key: d.key, name: d.name, kind: d.kind, targetPublicId, percent: Number(d.percent), minWeeks: d.minWeeks, minEatingDays: d.minEatingDays, minTiffins: d.minTiffins, foodCategory: d.foodCategory }];
    }),
    waivers,
    maxDiscountPct: settings.maxDiscountPct,
    deliveryCharges: {
      baseCharge: configRows[0] ? Number(configRows[0].baseCharge) : 0,
      strategyGroups: groupRows.map((g) => ({ publicId: g.publicId, name: g.name, description: g.description })),
      // Sets of an active tag only; a strategy in any other set combines freely.
      strategyConnections: connectionRows.flatMap((c) =>
        groupPublicIdById.has(c.groupId) ? [{ publicId: c.publicId, name: c.name, groupId: groupPublicIdById.get(c.groupId)! }] : [],
      ),
      deliveryStrategies: strategyRows.filter((s) => s.groupId != null && groupPublicIdById.has(s.groupId)).map((s) => ({
        id: s.id,
        publicId: s.publicId,
        name: s.name,
        description: s.description,
        chargeType: s.chargeType,
        chargeValue: Number(s.chargeValue),
        active: s.active,
        sortOrder: s.sortOrder,
        groupPublicId: groupPublicIdById.get(s.groupId!)!,
        connectionPublicId: s.connectionId == null ? null : (connectionRows.find((c) => c.id === s.connectionId)?.publicId ?? null),
        chargeBasis: s.chargeBasis,
      })),
      addressTags: tagRows.map((a) => ({
        id: a.id,
        publicId: a.publicId,
        name: a.name,
        description: a.description,
        chargeType: a.chargeType,
        chargeValue: Number(a.chargeValue),
        active: a.active,
        sortOrder: a.sortOrder,
      })),
    },
  };
  return { ...snapshot, deals: buildDealTable(snapshot) };
}

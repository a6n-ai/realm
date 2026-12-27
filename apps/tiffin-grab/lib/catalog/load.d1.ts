import { and, asc, eq, gte, isNull, or, type AnyColumn, type SQL } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import { sharedCache } from "@/lib/cache";
import * as s from "@/db/d1/schema";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { computeCustomPerTiffin } from "@/lib/custom-meal/pricing";
import { buildDealTable } from "@/lib/pricing/deals";
import { ofCategory } from "@/lib/pricing/discounts";
import { mealSizeDiscountFor } from "@/lib/pricing/meal-size-discount";
import { formatTuHuman } from "@/lib/menu/format-tu";
import { mealStyleOf, withDefaultStyle } from "./meal-styles";
import { templateOf } from "./templates";
import { WAIVER_KINDS, type CatalogAddon, type CatalogSnapshot, type WaiverKind } from "./types";

/** The app-settings facts a snapshot carries. They live outside the catalog tables, so the caller reads them. */
export type CatalogSettings = Pick<CatalogSnapshot, "minTiffinsPerWeek" | "maxTiffinsPerWeek" | "timezone" | "maxDiscountPct" | "cutoffHour" | "standingCutoffHour" | "weeklyCutoffs">;

// A client sees its own rows plus the shared ones (no organization). Omitted orgId = every row.
const scopedTo = (column: AnyColumn, orgId: string | null | undefined): SQL | undefined => (orgId ? or(isNull(column), eq(column, orgId)) : undefined);

// The two built-ins read as active even before their rows exist, so a fresh database never hides every plan.
const BUILT_INS = [
  { key: "tiffin", name: "Indian", template: "tiffin", active: true, minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null },
  { key: "healthy", name: "Health", template: "healthy", active: true, minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null },
] as const;

const dedupeByKey = <T extends { key: string }>(rows: T[]): T[] => {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
};

const SNAPSHOT_TTL_MS = 600_000;
// Shared tier (Workers KV) so a deploy or a cold isolate reads the stored snapshot instead of 17 tables; the per-isolate copy is capped at 60 s.
const snapshotCache = sharedCache("catalog-snapshot", SNAPSHOT_TTL_MS, 0, true);

type Stored = { at: number; value: CatalogSnapshot };

/**
 * For pages that only show or preview prices (public site, wizard, customer deliveries): a snapshot at most 10 minutes old, kept in
 * the shared cache so it survives deploys, and cut short at the next discount boundary (`validUntil`). Catalog writes evict it
 * (`invalidateCatalogSnapshot`); other isolates may still serve their own copy for up to 60 s after. The app settings are part of the
 * key, so changing one reads again. Order creation and payment checks keep calling `loadCatalogSnapshotD1`.
 * Callers get their own copy, so one request cannot change what the next one sees.
 */
export async function loadCatalogSnapshotCachedD1(db: Db, settings: CatalogSettings, orgId?: string | null, nowMs = Date.now()): Promise<CatalogSnapshot> {
  const key = `${orgId ?? ""}:${JSON.stringify(settings)}`;
  const hit = (await snapshotCache.get<Stored>(key))?.value;
  if (hit && nowMs - hit.at >= 0 && nowMs - hit.at < SNAPSHOT_TTL_MS && (hit.value.validUntil == null || nowMs < hit.value.validUntil)) return structuredClone(hit.value);
  const value = await loadCatalogSnapshotD1(db, settings, orgId, nowMs);
  const ttl = value.validUntil == null ? SNAPSHOT_TTL_MS : Math.min(SNAPSHOT_TTL_MS, Math.max(1, value.validUntil - nowMs));
  await snapshotCache.set<Stored>(key, { at: nowMs, value }, ttl);
  return structuredClone(value);
}

/**
 * The catalog the subscribe flow and checkout price from, read straight from D1. Ids are the text ids; the snapshot type still says bigint until the Postgres loader is deleted.
 * `settings` is passed in, since app settings are read elsewhere.
 */
export async function loadCatalogSnapshotD1(db: Db, settings: CatalogSettings, orgId?: string | null, nowMs = Date.now()): Promise<CatalogSnapshot> {
  const [allPlanRows, allMealRows, itemRows, allFreqRows, durRows, zoneRows, ownFoodCategories, categoryRows, memberships, addonRows, windowedDiscountRows, configRows, strategyRows, tagRows, groupRows, connectionRows, pricingRows, styleRows] = await Promise.all([
    db.select().from(s.plans).where(and(eq(s.plans.active, true), scopedTo(s.plans.organizationId, orgId))),
    db.select().from(s.mealSizes).where(and(eq(s.mealSizes.active, true), scopedTo(s.mealSizes.organizationId, orgId))),
    db.select().from(s.mealSizeItems).orderBy(s.mealSizeItems.sortOrder),
    db.select().from(s.deliveryFrequencies).where(and(eq(s.deliveryFrequencies.active, true), scopedTo(s.deliveryFrequencies.organizationId, orgId))),
    db.select().from(s.durationPackages).where(and(eq(s.durationPackages.active, true), scopedTo(s.durationPackages.organizationId, orgId))),
    db.select().from(s.deliveryZones).where(and(eq(s.deliveryZones.active, true), scopedTo(s.deliveryZones.organizationId, orgId))),
    db.select().from(s.foodCategories).orderBy(s.foodCategories.sortOrder, s.foodCategories.id),
    db.select().from(s.dishCategories),
    db.select({ categoryId: s.categoryPlans.categoryId, planId: s.categoryPlans.planId }).from(s.categoryPlans),
    db.select({ categoryKey: s.addons.category, key: s.addons.key, name: s.addons.name, planKey: s.plans.key, tuAmount: s.addons.tuAmount, pricePerTiffin: s.addons.pricePerTiffin, maxQty: s.addons.maxQty })
      .from(s.addons).leftJoin(s.plans, eq(s.plans.id, s.addons.planId)).where(eq(s.addons.active, true)).orderBy(asc(s.addons.name)),
    db.select().from(s.discounts).where(and(eq(s.discounts.active, true), scopedTo(s.discounts.organizationId, orgId), or(isNull(s.discounts.endsAt), gte(s.discounts.endsAt, nowMs)))),
    db.select().from(s.deliveryChargeConfigs).where(scopedTo(s.deliveryChargeConfigs.organizationId, orgId)).limit(1),
    db.select().from(s.deliveryStrategies).where(and(eq(s.deliveryStrategies.active, true), scopedTo(s.deliveryStrategies.organizationId, orgId))).orderBy(s.deliveryStrategies.sortOrder, s.deliveryStrategies.name),
    db.select().from(s.addressTags).where(and(eq(s.addressTags.active, true), scopedTo(s.addressTags.organizationId, orgId))).orderBy(s.addressTags.sortOrder, s.addressTags.name),
    db.select().from(s.deliveryStrategyGroups).where(and(eq(s.deliveryStrategyGroups.active, true), scopedTo(s.deliveryStrategyGroups.organizationId, orgId))).orderBy(s.deliveryStrategyGroups.sortOrder, s.deliveryStrategyGroups.name),
    db.select().from(s.deliveryStrategyConnections).where(scopedTo(s.deliveryStrategyConnections.organizationId, orgId)).orderBy(s.deliveryStrategyConnections.sortOrder, s.deliveryStrategyConnections.name),
    db.select({
      category: s.dishCategories.key, planKey: s.plans.key, pricePerTu: s.customMealPricing.pricePerTu, maxTu: s.customMealPricing.maxTu, active: s.customMealPricing.active,
    }).from(s.customMealPricing)
      .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.customMealPricing.categoryId))
      .innerJoin(s.plans, eq(s.plans.id, s.customMealPricing.planId)),
    db.select().from(s.mealStyles).where(scopedTo(s.mealStyles.organizationId, orgId)).orderBy(s.mealStyles.sortOrder, s.mealStyles.id),
  ]);
  const foodCategoryRows = [...ownFoodCategories.map((c) => ({ ...c, baseDeliveryCharge: c.baseDeliveryCharge == null ? null : Number(c.baseDeliveryCharge) })), ...BUILT_INS.filter((b) => !ownFoodCategories.some((r) => r.key === b.key))];
  const activeFoodCategories = foodCategoryRows.filter((c) => c.active);
  // A plan or delivery option hides only when its category is known and off; an unknown key reads as live.
  const offKeys = new Set(foodCategoryRows.filter((c) => !c.active).map((c) => c.key));
  // A section shows once its first menu is out. A later gap between menus must not take it off sale, so any released week counts.
  const sections = activeFoodCategories.filter((c): c is typeof c & { mealStyle: string } => "mealStyle" in c && !!c.mealStyle);
  if (sections.length) {
    const released = new Set((await db.selectDistinct({ key: s.menuWeeks.foodCategory }).from(s.menuWeeks).where(eq(s.menuWeeks.status, "released"))).map((r) => r.key));
    for (const c of sections) if (!released.has(c.key)) offKeys.add(c.key);
  }
  const sectionStyle = new Map(sections.map((c) => [c.key, c.mealStyle]));
  const freqRows = allFreqRows.filter((f) => !offKeys.has(f.foodCategory));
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
  const mealSizeDiscountRows = discountRows.filter((d) => d.kind === "meal_size").map((d) => ({ targetId: d.targetId, percent: Number(d.percent), amount: d.amount == null ? null : Number(d.amount), foodCategory: d.foodCategory }));
  const additiveDiscountRows = discountRows.filter((d): d is typeof d & { kind: "delivery" | "duration" } => d.kind === "delivery" || d.kind === "duration");
  const strategyPublicIdById = new Map(strategyRows.map((x) => [x.id, x.publicId]));
  // A strategy waiver whose strategy is inactive/missing is dropped, like a discount's target.
  const waivers = discountRows.flatMap((d) => {
    if (!isWaiverKind(d.kind)) return [];
    const targetPublicId = d.kind === "waiver_strategy" ? (d.targetId == null ? undefined : strategyPublicIdById.get(d.targetId)) : null;
    return targetPublicId === undefined ? [] : [{ key: d.key, name: d.name, kind: d.kind, targetPublicId, percent: Number(d.percent), foodCategory: d.foodCategory }];
  });
  const planRows = allPlanRows.filter((p) => !offKeys.has(p.foodCategory));
  const livePlanIds = new Set(planRows.map((p) => p.id));
  // Like a food category, a style hides its sizes only when it is known and off.
  const styles = withDefaultStyle(styleRows);
  const offStyles = new Set(styles.filter((x) => !x.active).map((x) => x.key));
  const mealRows = allMealRows.filter((m) => livePlanIds.has(m.planId) && !offStyles.has(mealStyleOf(m)));

  // Slots per food category: the enabled dish categories that belong to any of the category's plans (all plans, active or not, as the Postgres ref reads).
  const slotKeys: Record<string, string[]> = {};
  const categoryLabels: Record<string, string> = {};
  for (const fc of activeFoodCategories) {
    const typePlanIds = new Set(allPlanRows.filter((p) => p.foodCategory === fc.key).map((p) => p.id));
    const inType = new Set(memberships.filter((m) => m.planId != null && typePlanIds.has(m.planId)).map((m) => m.categoryId));
    const slots = dedupeByKey([...categoryRows].filter((c) => c.enabled && inType.has(c.id)).sort((a, b) => a.sortOrder - b.sortOrder));
    slotKeys[fc.key] = slots.map((c) => c.key);
    for (const c of slots) categoryLabels[c.key] = c.label;
  }
  const weekendCategories = new Set(categoryRows.filter((c) => c.weekend).map((c) => c.key));
  const tuByCategory = new Map(categoryRows.map((c) => [c.key, { tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel }]));
  const categoryIcons = Object.fromEntries(categoryRows.flatMap((c) => (c.icon ? [[c.key, c.icon]] : [])));
  const planKeyById = new Map(planRows.map((p) => [p.id, p.key]));
  const planCategoryById = new Map(planRows.map((p) => [p.id, p.foodCategory]));
  const itemsByMealSize = new Map<string, typeof itemRows>();
  for (const item of itemRows) {
    if (item.mealSizeId == null) continue;
    const bucket = itemsByMealSize.get(item.mealSizeId);
    if (bucket) bucket.push(item);
    else itemsByMealSize.set(item.mealSizeId, [item]);
  }
  const addonsByCategory = new Map<string, CatalogAddon[]>();
  for (const r of addonRows) {
    const cat = tuByCategory.get(r.categoryKey) ?? null;
    const tuAmount = Number(r.tuAmount);
    const list = addonsByCategory.get(r.categoryKey) ?? [];
    list.push({ key: r.key, name: r.name, category: r.categoryKey, planKey: r.planKey, tuAmount, pricePerTiffin: Number(r.pricePerTiffin), maxQty: r.maxQty, portion: cat == null ? null : formatTuHuman(cat, tuAmount) });
    addonsByCategory.set(r.categoryKey, list);
  }
  const activePricing = pricingRows.filter((r) => r.active).map((r) => ({ category: r.category, planKey: r.planKey, pricePerTu: Number(r.pricePerTu), maxTu: r.maxTu == null ? null : Number(r.maxTu) }));
  // Custom sizes are priced live per TU, so a pricing change reaches renewals without rewriting the shared meal_sizes row.
  const customPrice = (m: (typeof mealRows)[number], items: typeof itemRows) => {
    if (!m.custom) return { basePrice: Number(m.basePrice), priceable: true };
    try {
      const basePrice = computeCustomPerTiffin(items.map((i) => ({ category: i.category, planKey: planKeyById.get(i.planId) ?? "", tuAmount: Number(i.tuAmount) })), activePricing as never);
      return { basePrice, priceable: true };
    } catch (err) {
      if (err instanceof ValidationError) return { basePrice: Number(m.basePrice), priceable: false };
      throw err;
    }
  };
  const stylesWithDays = new Set(styles.filter((x) => x.deliveryDays?.length).map((x) => x.key));
  const quantityCategories = new Set(activeFoodCategories.filter((c) => templateOf(c).ordering === "quantity").map((c) => c.key));
  // A category that orders by quantity keeps its own options, unless it is the style's own section.
  const ownDelivery = (m: (typeof mealRows)[number]) => {
    const category = planCategoryById.get(m.planId) ?? "";
    return stylesWithDays.has(mealStyleOf(m)) && (!quantityCategories.has(category) || sectionStyle.has(category));
  };
  const snapshot = {
    validUntil,
    foodCategories: activeFoodCategories.map((c) => ({ key: c.key, name: c.name, template: c.template, ordering: templateOf(c).ordering, minUnitsPerWeek: c.minUnitsPerWeek, maxUnitsPerWeek: c.maxUnitsPerWeek, baseDeliveryCharge: c.baseDeliveryCharge, ...(sectionStyle.has(c.key) && { mealStyle: sectionStyle.get(c.key), unitLabel: "unitLabel" in c ? c.unitLabel : null }) })),
    plans: planRows.map((p) => ({ id: p.id, publicId: p.publicId, key: p.key, name: p.name, description: p.description, planType: p.planType, foodCategory: p.foodCategory, offeredSlots: slotKeys[p.foodCategory] ?? [], allowedStartDays: p.allowedStartDays, ...(sectionStyle.has(p.foodCategory) && { mealStyle: sectionStyle.get(p.foodCategory), dietPlanKey: p.dietPlanId ? planKeyById.get(p.dietPlanId) ?? null : null }) })),
    mealSizes: mealRows.map((m) => {
      const items = itemsByMealSize.get(m.id) ?? [];
      const priced = customPrice(m, items);
      return {
        id: m.id, publicId: m.publicId, key: m.key, name: m.name, description: m.description, planId: m.planId, planKey: planKeyById.get(m.planId)!, mealStyle: mealStyleOf(m), ownDelivery: ownDelivery(m), tier: m.tier, components: m.components,
        items: items.map((i) => {
          const tuAmount = Number(i.tuAmount);
          const cat = tuByCategory.get(i.category) ?? null;
          return { name: i.name, category: i.category, tuAmount, planKey: planKeyById.get(i.planId), maxTuAmount: i.maxTuAmount == null ? null : Number(i.maxTuAmount), portion: cat == null ? null : formatTuHuman(cat, tuAmount) };
        }),
        kcalMin: m.kcalMin, kcalMax: m.kcalMax, proteinG: m.proteinG, carbsG: m.carbsG, fatG: m.fatG,
        basePrice: priced.basePrice,
        ...mealSizeDiscountFor(m.id as never, priced.basePrice, ofCategory(mealSizeDiscountRows, planCategoryById.get(m.planId)) as never),
        trial: m.trial,
        custom: m.custom,
        priceable: priced.priceable,
        servesWeekends: items.some((i) => weekendCategories.has(i.category)),
        allowedDays: m.allowedDays?.length ? (m.allowedDays as DayOfWeek[]) : null,
      };
    }),
    mealStyles: styles.filter((x) => x.active).map((x) => ({ key: x.key, name: x.name, description: x.description, icon: x.icon })),
    frequencies: freqRows.map((f) => ({ id: f.id, publicId: f.publicId, key: f.key, name: f.name, daysPerWeek: f.daysPerWeek, weekdays: f.weekdays, foodCategory: f.foodCategory, mealStyle: f.mealStyle })),
    durations: durRows.map((d) => ({ id: d.id, publicId: d.publicId, weeks: d.weeks })),
    zones: zoneRows.map((z) => ({ id: z.id, publicId: z.publicId, name: z.name, radiusKm: z.radiusKm == null ? null : Number(z.radiusKm), postalPrefixes: z.postalPrefixes, slotWindow: z.slotWindow, active: z.active, lat: z.lat == null ? null : Number(z.lat), lng: z.lng == null ? null : Number(z.lng) })),
    categoryLabels,
    categoryIcons,
    addonsByCategory: Object.fromEntries(addonsByCategory),
    minTiffinsPerWeek: settings.minTiffinsPerWeek,
    maxTiffinsPerWeek: settings.maxTiffinsPerWeek,
    timezone: settings.timezone,
    maxDiscountPct: settings.maxDiscountPct,
    cutoffHour: settings.cutoffHour,
    standingCutoffHour: settings.standingCutoffHour,
    weeklyCutoffs: settings.weeklyCutoffs,
    // A row whose target is inactive/missing is dropped rather than widened to "all".
    discounts: additiveDiscountRows.flatMap((d) => {
      const targetPublicId = d.targetId == null ? null : publicIdByTarget.get(`${d.kind}:${d.targetId}`) ?? undefined;
      return targetPublicId === undefined ? [] : [{ key: d.key, name: d.name, kind: d.kind, targetPublicId, percent: Number(d.percent), minWeeks: d.minWeeks, minEatingDays: d.minEatingDays, minTiffins: d.minTiffins, foodCategory: d.foodCategory }];
    }),
    waivers,
    deliveryCharges: {
      baseCharge: configRows[0] ? Number(configRows[0].baseCharge) : 0,
      strategyGroups: groupRows.map((g) => ({ publicId: g.publicId, name: g.name, description: g.description })),
      // Sets of an active tag only; a strategy in any other set combines freely.
      strategyConnections: connectionRows.flatMap((c) => (groupPublicIdById.has(c.groupId) ? [{ publicId: c.publicId, name: c.name, groupId: groupPublicIdById.get(c.groupId)! }] : [])),
      deliveryStrategies: strategyRows.filter((x) => x.groupId != null && groupPublicIdById.has(x.groupId)).map((x) => ({
        id: x.id, publicId: x.publicId, name: x.name, description: x.description, chargeType: x.chargeType, chargeValue: Number(x.chargeValue), active: x.active, sortOrder: x.sortOrder,
        groupPublicId: groupPublicIdById.get(x.groupId!)!,
        connectionPublicId: x.connectionId == null ? null : (connectionRows.find((c) => c.id === x.connectionId)?.publicId ?? null),
        chargeBasis: x.chargeBasis,
      })),
      addressTags: tagRows.map((a) => ({ id: a.id, publicId: a.publicId, name: a.name, description: a.description, chargeType: a.chargeType, chargeValue: Number(a.chargeValue), active: a.active, sortOrder: a.sortOrder })),
    },
  };
  return { ...snapshot, deals: buildDealTable(snapshot as never) } as unknown as CatalogSnapshot;
}

/** After a catalog write: drop the shared snapshot and refresh the public site. */
export async function invalidateCatalogSnapshot(): Promise<void> {
  await snapshotCache.evictAll();
  const { revalidatePublicSiteD1 } = await import("@/lib/landing/revalidate-site.d1");
  const { db } = await import("@/db/d1/client");
  revalidatePublicSiteD1(db);
}

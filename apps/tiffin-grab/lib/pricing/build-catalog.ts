import { ValidationError } from "@foundry/commons";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { mealSizeAddons, type CatalogSnapshot } from "@/lib/catalog/types";
import type { PricingCatalog, PricingSelections } from "./types";
import { ofCategory, applicableRules } from "@/lib/pricing/discounts";
import { effectivePrice } from "@/lib/pricing/meal-size-discount";
import { dayAllowed, onlyOnMessage, orderDeliveryDays, planWeek, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { categoryRules } from "@/lib/catalog/category-rules";
import { splitError } from "@/lib/orders/ordering";

export const MIN_PERSONS = 1;
export const MAX_PERSONS = 5;

export type ResolvedAddon = { key: string; name: string; category: string; planKey: string | null; tuAmount: number; pricePerTiffin: number; qty: number; maxQty: number };

// Never trust a caller's add-on picks as-is: re-derive eligibility (and the maxQty ceiling)
// from the catalog and reject anything outside it. Checkout and mid-plan add-ons both go
// through here.
export function resolveAddonSelections(
  catalog: Parameters<typeof mealSizeAddons>[0],
  selections: { key: string; qty: number }[],
): ResolvedAddon[] {
  if (new Set(selections.map((s) => s.key)).size !== selections.length) {
    throw new ValidationError("Each add-on can only be listed once");
  }
  const eligible = new Map(mealSizeAddons(catalog).map((a) => [a.key, a]));
  return selections.map(({ key, qty }) => {
    const addon = eligible.get(key);
    if (!addon) throw new ValidationError(`Add-on not available: ${key}`);
    if (!Number.isInteger(qty) || qty < 1 || qty > addon.maxQty) {
      throw new ValidationError(`Invalid quantity for ${addon.name} (1–${addon.maxQty})`);
    }
    return { key: addon.key, name: addon.name, category: addon.category, planKey: addon.planKey ?? null, tuAmount: addon.tuAmount, pricePerTiffin: addon.pricePerTiffin, qty, maxQty: addon.maxQty };
  });
}

export function buildPricingCatalog(snapshot: CatalogSnapshot, selections: PricingSelections): PricingCatalog {
  assertPersons(selections.persons);
  if (!Array.isArray(selections.mealSlots) || selections.mealSlots.length === 0) {
    throw new ValidationError("At least one category is required");
  }

  const mealSize = snapshot.mealSizes.find((m) => m.publicId === selections.mealSizeId);
  if (!mealSize) throw new ValidationError("Invalid meal size");
  if (!mealSize.priceable) throw new ValidationError("This custom meal is no longer available. Please choose a plan.");

  const frequency = snapshot.frequencies.find((f) => f.key === selections.frequencyKey);
  if (!frequency) throw new ValidationError("Invalid frequency");

  if (!snapshot.durations.some((d) => d.weeks === selections.durationWeeks)) {
    throw new ValidationError("Invalid duration");
  }

  const foodCategory = planFoodCategory(snapshot, mealSize.planKey);
  const rules = categoryRules(snapshot, foodCategory);
  const quantity = rules.ordering === "quantity";
  // Meals the whole plan bills; also the figure a meal tier is measured against.
  let planUnits: number | null = null;
  let mealDays: DayOfWeek[] | null = null;
  if (quantity) {
    mealDays = orderDeliveryDays({ frequencyKey: frequency.key, weekdays: frequency.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });
    if (selections.persons !== 1) throw new ValidationError("A meal plan is for one person");
    if ((selections.addonSelections ?? []).length > 0) throw new ValidationError("A meal plan can't take add-ons");
    if (mealDays.length < 1 || mealDays.length > 2) throw new ValidationError("Meal plans deliver 1 or 2 days a week");
    if (mealDays.some((d) => !dayAllowed(d, mealSize.allowedDays))) throw new ValidationError(onlyOnMessage(mealSize.allowedDays!));
    // Server-action input: the shape is not guaranteed by the type.
    const split: unknown = selections.unitsPerDelivery;
    const message = splitError(Array.isArray(split) ? (split as number[]) : [], { deliveryDays: mealDays.length, min: rules.limits.min, max: rules.limits.max, trial: false });
    if (message) throw new ValidationError(message);
    planUnits = (split as number[]).reduce((sum, n) => sum + n, 0) * selections.durationWeeks;
  } else if (selections.unitsPerDelivery !== undefined) {
    throw new ValidationError("A plan by eating days has no meal split");
  }

  const addons = resolveAddonSelections(snapshot, selections.addonSelections ?? []);

  const duration = snapshot.durations.find((d) => d.weeks === selections.durationWeeks);
  if (!duration) throw new ValidationError("Invalid duration");
  const rows = ofCategory(snapshot.discounts, foodCategory);
  const eatingDays = quantity ? 0 : selections.eatingDays?.length ?? frequency.daysPerWeek + (selections.includeSaturday ? 1 : 0) + (selections.includeSunday ? 1 : 0);
  const applicable = applicableRules(
    rows.map((d) => ({ key: d.key, kind: d.kind, percent: d.percent, targetKey: d.targetPublicId, minWeeks: d.minWeeks, minEatingDays: d.minEatingDays, minTiffins: d.minTiffins ?? null })),
    {
      targets: { delivery: frequency.publicId, duration: duration.publicId },
      weeks: selections.durationWeeks,
      eatingDays,
      tiffins: planUnits ?? eatingDays * selections.durationWeeks * selections.persons,
    },
  );
  const byKey = new Map(rows.map((d) => [d.key, d]));
  const discounts = applicable.map((d) => ({
    key: d.key,
    // The admin-given name is what the customer reads ("Launch offer (10%)").
    label: `${byKey.get(d.key)!.name.trim() || (byKey.get(d.key)!.kind === "delivery" ? "Delivery schedule discount" : "Plan length discount")} (${d.percent}%)`,
    percent: d.percent,
  }));

  const deliveryCount = mealDays ? mealDays.length * selections.durationWeeks : planDeliveryCount(frequency, selections);
  const deliveryChargeConfig = buildDeliveryChargeConfig(snapshot, selections, deliveryCount, foodCategory);

  return {
    mealSize: { id: mealSize.publicId, basePrice: effectivePrice(mealSize.basePrice, mealSize) },
    frequency: { key: frequency.key, daysPerWeek: frequency.daysPerWeek },
    addons,
    discounts,
    maxDiscountPct: snapshot.maxDiscountPct ?? APP_DEFAULTS.maxDiscountPct,
    deliveryCount,
    waivers: catalogWaivers(snapshot, foodCategory),
    deliveryChargeConfig,
    ...(quantity ? { ordering: "quantity" as const, unit: "meal" as const } : {}),
  };
}

/** The food category a meal size is sold in; "tiffin" when its plan isn't in the snapshot. */
export const planFoodCategory = (snapshot: Pick<CatalogSnapshot, "plans">, planKey: string): string =>
  snapshot.plans.find((p) => p.key === planKey)?.foodCategory ?? "tiffin";

export function catalogWaivers(snapshot: CatalogSnapshot, foodCategory = "tiffin"): NonNullable<PricingCatalog["waivers"]> {
  return ofCategory(snapshot.waivers, foodCategory).map((w) => ({ key: w.key, name: w.name, kind: w.kind, strategyId: w.targetPublicId, percent: w.percent }));
}

export function assertPersons(persons: number): void {
  if (!Number.isInteger(persons) || persons < MIN_PERSONS || persons > MAX_PERSONS) {
    throw new ValidationError(`Persons must be an integer ${MIN_PERSONS}–${MAX_PERSONS}`);
  }
}

/** Validates the delivery picks against the catalog and prices them; undefined when the catalog has no delivery charges. */
export function buildDeliveryChargeConfig(
  snapshot: CatalogSnapshot,
  selections: Pick<PricingSelections, "deliveryStrategyIds" | "deliveryTagId" | "addressTagId">,
  deliveryCount: number,
  foodCategory = "tiffin",
): PricingCatalog["deliveryChargeConfig"] {
  const dc = snapshot.deliveryCharges;
  if (!dc) return undefined;
  const picks: unknown = selections.deliveryStrategyIds ?? [];
  const tagPick: unknown = selections.deliveryTagId ?? null;
  // Server-action input: the shape is not guaranteed by the type.
  if (!Array.isArray(picks) || picks.some((p) => typeof p !== "string") || (tagPick !== null && typeof tagPick !== "string")) {
    throw new ValidationError("Invalid delivery options");
  }
  if (tagPick && !dc.strategyGroups?.some((g) => g.publicId === tagPick)) throw new ValidationError("That place type isn't available");
  const sets = new Set<string>();
  const strategies = (picks as string[]).map((id) => {
    const s = dc.deliveryStrategies.find((o) => o.publicId === id && o.active);
    if (!s) throw new ValidationError("That delivery strategy isn't available");
    // Every pick sits under the one place type the customer chose.
    if (s.groupPublicId !== (tagPick ?? (dc.deliveryStrategies.find((o) => o.publicId === picks[0])?.groupPublicId ?? null))) {
      throw new ValidationError("Delivery strategies must all be for the chosen place");
    }
    // One pick per connected set: they are alternatives, each with its own price.
    if (s.connectionPublicId) {
      if (sets.has(s.connectionPublicId)) {
        const set = dc.strategyConnections?.find((c) => c.publicId === s.connectionPublicId);
        throw new ValidationError(`Pick only one of ${set?.name || "those connected strategies"}`);
      }
      sets.add(s.connectionPublicId);
    }
    const group = dc.strategyGroups?.find((g) => g.publicId === s.groupPublicId);
    return { id: s.publicId, name: s.name, group: group?.name ?? null, chargeType: s.chargeType, chargeValue: s.chargeValue, basis: s.chargeBasis ?? "once" };
  });

  const at = selections.addressTagId ? dc.addressTags.find((a) => a.publicId === selections.addressTagId && a.active) : null;
  if (selections.addressTagId && !at) throw new ValidationError("Invalid address tag");

  return {
    baseCharge: categoryRules(snapshot, foodCategory).baseDeliveryCharge ?? dc.baseCharge,
    deliveryStrategies: strategies,
    deliveryCount,
    addressTag: at ? { id: at.publicId, name: at.name, chargeType: at.chargeType, chargeValue: at.chargeValue } : null,
  };
}

/**
 * Delivery trips in the whole plan: each week's eating days ride the delivery days (a Friday
 * trip can carry Sat + Sun), times the weeks. Persons share a trip, so they don't count.
 */
export function planDeliveryCount(
  frequency: { key: string; weekdays: string[] | null },
  selections: Pick<PricingSelections, "eatingDays" | "includeSaturday" | "includeSunday" | "durationWeeks">,
): number {
  const deliveryDays = orderDeliveryDays({
    frequencyKey: frequency.key,
    weekdays: frequency.weekdays as DayOfWeek[] | null,
    includeSaturday: selections.includeSaturday,
    includeSunday: selections.includeSunday,
  });
  const trips = planWeek(deliveryDays, selections.eatingDays ?? deliveryDays)?.length ?? deliveryDays.length;
  return trips * selections.durationWeeks;
}

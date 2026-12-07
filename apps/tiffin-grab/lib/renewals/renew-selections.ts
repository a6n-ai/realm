import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { DEFAULT_EATING_DAYS, FIXED_PERSONS, firstBlockedStep, initialSelections, reconcileSelections, type WizardSelections } from "@/lib/wizard/selections";
import { isWeekendDay } from "@foundry/commons/util/dates";
import type { Ordering } from "@/db/schema/enums";
import { fitSplit, isQuantityOrder, splitError } from "@/lib/orders/ordering";
import { categoryRules } from "@/lib/catalog/category-rules";
import { orderDeliveryDays } from "@/lib/deliveries/schedule/delivery-days";

export type RenewSource = {
  planKey: string;
  mealSizePublicId: string | null;
  frequencyKey: string;
  /** Null on legacy orders that never stored days. */
  eatingDays: DayOfWeek[] | null;
  durationWeeks: number;
  trialLength: number | null;
  ordering: Ordering;
  unitsPerDelivery: number[] | null;
};

/** Orders from before days were stored: the frequency's own weekdays (minus weekends the size doesn't serve), else Mon to Fri. */
function legacyEatingDays(catalog: ClientCatalogSnapshot, src: RenewSource): DayOfWeek[] {
  const weekdays = catalog.frequencies.find((f) => f.key === src.frequencyKey)?.weekdays as DayOfWeek[] | undefined;
  const weekends = catalog.mealSizes.find((m) => m.publicId === src.mealSizePublicId)?.servesWeekends ?? true;
  const days = (weekdays ?? []).filter((d) => weekends || (!isWeekendDay(d)));
  return days.length ? days : DEFAULT_EATING_DAYS;
}

/**
 * The prior plan as wizard picks, or null when it can't be renewed in one tap (meal plan, trial,
 * retired size or frequency, days the frequency no longer allows). The wizard's own blocked-step check
 * is the single "usable" rule, so quick renew can never offer what the wizard would refuse.
 */
export function renewSelections(catalog: ClientCatalogSnapshot, src: RenewSource, startDate: string): WizardSelections | null {
  // The wizard picks days; it has nowhere to put a meal split yet.
  if (isQuantityOrder(src)) return null;
  if (src.trialLength != null) return null;
  const eatingDays = src.eatingDays?.length ? src.eatingDays : legacyEatingDays(catalog, src);
  const s = reconcileSelections(catalog, {
    planKey: src.planKey,
    mealSizeId: src.mealSizePublicId ?? "",
    frequencyKey: src.frequencyKey,
    eatingDays,
    persons: FIXED_PERSONS,
    mealSlots: [],
    includeSaturday: eatingDays.includes("sat"),
    includeSunday: eatingDays.includes("sun"),
    durationWeeks: src.durationWeeks,
    startDate,
    addonSelections: [],
  });
  return firstBlockedStep(catalog, s) === null ? s : null;
}

/** Quote links and the "full" escape hatch keep the stepper; a missing prior plan has nothing to renew. */
export function renewPageMode(p: { quoteParams: boolean; full: boolean; data: unknown | null }): "quick" | "wizard" {
  return p.quoteParams || p.full || p.data == null ? "wizard" : "quick";
}

/**
 * A meal plan's split carried over, checked against today's limits. Null for a days source, a trial, or a plan,
 * meal size or delivery option the catalog no longer sells. The meal form shows `splitError` before it quotes.
 */
export function renewMealSplit(catalog: ClientCatalogSnapshot, src: RenewSource): { unitsPerDelivery: number[]; splitError: string | null } | null {
  if (!isQuantityOrder(src) || src.trialLength != null || !src.unitsPerDelivery) return null;
  const plan = catalog.plans.find((p) => p.key === src.planKey);
  const frequency = catalog.frequencies.find((f) => f.key === src.frequencyKey);
  if (!plan || !frequency || !catalog.mealSizes.some((m) => m.publicId === src.mealSizePublicId && m.planKey === src.planKey)) return null;
  const deliveryDays = orderDeliveryDays({ frequencyKey: frequency.key, weekdays: frequency.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false }).length;
  return {
    unitsPerDelivery: src.unitsPerDelivery,
    splitError: splitError(src.unitsPerDelivery, { deliveryDays, ...categoryRules(catalog, plan.foodCategory).limits, trial: false }),
  };
}

/** The prior meal order as Health form picks: the split kept, or refit when today's limits refuse it. Start date stays empty. */
export function mealPrefill(catalog: ClientCatalogSnapshot, src: RenewSource): WizardSelections | null {
  const carried = renewMealSplit(catalog, src);
  if (!carried) return null;
  const weekdays = (catalog.frequencies.find((f) => f.key === src.frequencyKey)?.weekdays ?? []) as DayOfWeek[];
  const rules = categoryRules(catalog, catalog.plans.find((p) => p.key === src.planKey)!.foodCategory);
  return reconcileSelections(catalog, {
    ...initialSelections,
    planKey: src.planKey,
    mealSizeId: src.mealSizePublicId ?? "",
    frequencyKey: src.frequencyKey,
    eatingDays: [],
    durationWeeks: src.durationWeeks,
    unitsPerDelivery: carried.splitError ? fitSplit(carried.unitsPerDelivery, weekdays, rules) : carried.unitsPerDelivery,
  });
}

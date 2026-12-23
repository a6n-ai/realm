import { onlyOnMessage, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { parseIsoDateUtc, ValidationError, weekdayKey } from "@foundry/commons";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { effectivePrice } from "@/lib/pricing/meal-size-discount";
import { assertPersons, buildDeliveryChargeConfig, catalogWaivers, planFoodCategory } from "@/lib/pricing/build-catalog";
import type { PricingCatalog, PricingSelections } from "@/lib/pricing/types";
import type { TrialSettings } from "./schedule";
import { categoryRules } from "@/lib/catalog/category-rules";
import { assertTrialStart, durationWeeksCovering, orderedTrialWeekdays, resolveTrialDays, resolveTrialMeals, trialDeliveryDates, trialSendDays } from "./schedule";
import { orderToday } from "@/lib/dates/order-today";

export type TrialQuote = {
  dates: string[];
  /** Weekdays of `dates`, in week order: the order's eating days, like a regular meal size. */
  eatingDays: DayOfWeek[];
  length: number;
  weekdays: string[];
  frequencyKey: string;
  frequencyId: bigint;
  durationWeeks: number;
  /** `[meals]` for a meal category, null for a trial by days. */
  unitsPerDelivery: number[] | null;
  /** Selections that make priceSubscription bill `length` tiffins and no weekly discount. */
  pricingSelections: PricingSelections;
  catalog: PricingCatalog;
};

/** Reads the trial settings of a food category: where they live depends on the database, so the caller supplies it. */
export type TrialSettingsReader = (foodCategory: string) => Promise<TrialSettings>;
export type QuoteTrialFn = (snapshot: CatalogSnapshot, selections: PricingSelections, startBase?: Date) => Promise<TrialQuote>;

export async function quoteTrialWith(
  readSettings: TrialSettingsReader,
  snapshot: CatalogSnapshot,
  selections: PricingSelections,
  /** The day start rules count from. */
  startBase?: Date,
): Promise<TrialQuote> {
  const meal = snapshot.mealSizes.find((m) => m.publicId === selections.mealSizeId);
  if (!meal?.trial) throw new ValidationError("This meal isn't a trial");
  if (meal.custom) throw new ValidationError("A custom meal can't be a trial");

  const foodCategory = planFoodCategory(snapshot, meal.planKey);
  const from = startBase ?? orderToday(snapshot, foodCategory);
  const settings = await readSettings(foodCategory);
  const weekdays = trialSendDays(settings.weekdays, meal.servesWeekends, meal.allowedDays);
  if (settings.maxDays == null || settings.maxDays < 1 || weekdays.length === 0) {
    // Trial days exist but none suits this size: say which days it is made on.
    const allSend = trialSendDays(settings.weekdays, meal.servesWeekends);
    const trialsOn = settings.maxDays != null && settings.maxDays >= 1 && allSend.length > 0;
    throw new ValidationError(trialsOn && meal.allowedDays?.length ? onlyOnMessage(meal.allowedDays) : "Trials aren't available right now");
  }
  const quantity = categoryRules(snapshot, foodCategory).ordering === "quantity";
  // A meal trial is one delivery of the chosen meals; a trial by days is one tiffin on each chosen day.
  let sendDays: DayOfWeek[];
  let length: number;
  let dates: string[];
  let meals: number | null = null;
  if (quantity) {
    meals = resolveTrialMeals(settings, selections.trialDays);
    sendDays = weekdays;
    length = 1;
    assertTrialStart(selections.startDate, sendDays, from);
    dates = [selections.startDate];
  } else {
    if (selections.unitsPerDelivery !== undefined) throw new ValidationError("A plan by eating days has no meal split");
    ({ sendDays, length } = resolveTrialDays(weekdays, settings.maxDays, selections.eatingDays, selections.trialDays, settings.minUnits ?? 1));
    assertTrialStart(selections.startDate, sendDays, from);
    dates = trialDeliveryDates(selections.startDate, length, sendDays);
  }

  // The trial's delivery frequency from Trial settings, stored on the order like a meal size's.
  const frequency = snapshot.frequencies.find((f) => f.key === settings.frequencyKey);
  if (!frequency) throw new ValidationError("Trials aren't available right now");

  const persons = quantity ? 1 : selections.persons;
  assertPersons(persons);

  const pricingSelections: PricingSelections = {
    ...selections,
    trialDays: meals ?? length,
    eatingDays: undefined,
    ...(meals != null ? { unitsPerDelivery: [meals] } : {}),
    durationWeeks: 1,
    includeSaturday: false,
    includeSunday: false,
    addonSelections: [],
    persons,
    mealSlots: selections.mealSlots.length > 0 ? selections.mealSlots : ["lunch"],
  };

  return {
    dates,
    eatingDays: quantity ? [] : orderedTrialWeekdays(dates.map((d) => weekdayKey(parseIsoDateUtc(d)))),
    length,
    weekdays: sendDays,
    frequencyKey: frequency.key,
    frequencyId: frequency.id,
    durationWeeks: quantity ? 1 : durationWeeksCovering(dates[0]!, dates.at(-1)!),
    unitsPerDelivery: meals != null ? [meals] : null,
    pricingSelections,
    catalog: trialCatalog(snapshot, meal, length, pricingSelections, foodCategory, quantity),
  };
}

function trialCatalog(
  snapshot: CatalogSnapshot,
  meal: CatalogSnapshot["mealSizes"][number],
  length: number,
  selections: PricingSelections,
  foodCategory: string,
  quantity: boolean,
): PricingCatalog {
  return {
    mealSize: { id: meal.publicId, basePrice: effectivePrice(meal.basePrice, meal) },
    // A meal trial is one delivery however many meals it holds.
    frequency: { key: "trial", daysPerWeek: quantity ? 1 : length },
    addons: [],
    discounts: [],
    maxDiscountPct: snapshot.maxDiscountPct ?? APP_DEFAULTS.maxDiscountPct,
    deliveryCount: quantity ? 1 : length,
    waivers: catalogWaivers(snapshot, foodCategory),
    deliveryChargeConfig: buildDeliveryChargeConfig(snapshot, selections, quantity ? 1 : length, foodCategory),
    ...(quantity ? { ordering: "quantity" as const, unit: "meal" as const } : {}),
  };
}

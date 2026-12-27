import { ValidationError } from "@foundry/commons";
import { STYLE_OPTION_MESSAGE, styleOptionFits } from "@/lib/catalog/meal-styles";
import { deliveryOptionFits } from "@/lib/catalog/plan-type";
import { DeliveryOptionCategoryError } from "@/lib/errors";
import { planDaysError, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { buildPricingCatalog } from "@/lib/pricing/build-catalog";
import { postCatalogSubtotal } from "@/lib/pricing/discounts";
import { priceSubscription, type PricingSelections } from "@/lib/pricing";
import type { QuoteTrialFn } from "@/lib/trial/quote-core";
import { categoryRules } from "@/lib/catalog/category-rules";

/**
 * Cart pricing shared by the wizard preview and the staff preview: trial quote, the
 * same day rules createOrder applies, the pricing catalog, the base price and the
 * post-catalog subtotal. createOrder interleaves other checks between these steps,
 * so it keeps its own copy. The trial quote is passed in so Postgres and D1 each bring their own settings read.
 */
export async function priceCartWith(quoteTrial: QuoteTrialFn, snapshot: CatalogSnapshot, selections: PricingSelections) {
  const mealSize = snapshot.mealSizes.find((m) => m.publicId === selections.mealSizeId);
  const trial = mealSize?.trial ? await quoteTrial(snapshot, selections) : null;
  if (mealSize) {
    const freqKey = trial ? trial.frequencyKey : selections.frequencyKey;
    const freq = snapshot.frequencies.find((f) => f.key === freqKey);
    const foodCategory = snapshot.plans.find((p) => p.key === mealSize.planKey)?.foodCategory ?? "tiffin";
    if (freq && !deliveryOptionFits(freq.foodCategory, foodCategory)) throw new DeliveryOptionCategoryError();
    if (freq && !trial && !styleOptionFits(freq, mealSize)) throw new ValidationError(STYLE_OPTION_MESSAGE);
    // A meal plan rides its option's days; the pricing catalog checks them against the meal size.
    const daysErr = categoryRules(snapshot, foodCategory).ordering === "quantity" ? null : planDaysError({
      eatingDays: (trial ? trial.eatingDays : selections.eatingDays ?? []) as DayOfWeek[],
      includeSaturday: !trial && selections.includeSaturday,
      includeSunday: !trial && selections.includeSunday,
      frequencyWeekdays: freq ? ((freq.weekdays ?? null) as DayOfWeek[] | null) : undefined,
      servesWeekends: mealSize.servesWeekends,
      allowed: mealSize.allowedDays,
      trial: trial != null,
    });
    if (daysErr) throw new ValidationError(daysErr);
  }
  const catalog = trial ? trial.catalog : buildPricingCatalog(snapshot, selections);
  const pricedSelections = trial ? trial.pricingSelections : selections;
  const base = priceSubscription(pricedSelections, catalog);
  const postCatalog = postCatalogSubtotal(base.subtotal, base.adjustments);
  return { mealSize, trial, catalog, pricedSelections, base, postCatalog };
}

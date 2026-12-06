import { computeTax, type TaxLine } from "@foundry/payments";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { round2 } from "@foundry/commons/util/money";
import { resolveCatalogDiscounts } from "@foundry/discounts";
import type { PricingCatalog, PricingLine, PricingResult, PricingSelections } from "./types";
import { calculateDeliveryCharge, type DeliveryChargeCalculationResult } from "@foundry/delivery";
import { deliveryWaiverLines, taxWaiverLine } from "./waivers";
import { weeklyUnitsOf } from "@/lib/orders/ordering";


export function priceSubscription(
  selections: PricingSelections,
  catalog: PricingCatalog,
  adjustments: PricingLine[] = [],
  taxes: TaxLine[] = [],
): PricingResult {
  const deliveryDays = selections.eatingDays
    ? selections.eatingDays.length
    : catalog.frequency.daysPerWeek +
      (selections.includeSaturday ? 1 : 0) +
      (selections.includeSunday ? 1 : 0);

  // Slot-agnostic: one tiffin per delivery day per person, regardless of slot count.
  // A meal plan bills the meals it lists for each week; persons and eating days do not enter.
  const quantity = catalog.ordering === "quantity";
  const tiffinCount = quantity ? weeklyUnitsOf(selections.unitsPerDelivery ?? null) * selections.durationWeeks : deliveryDays * selections.durationWeeks * selections.persons;

  const perTiffinPrice = round2(catalog.mealSize.basePrice);
  const tiffinSubtotal = round2(perTiffinPrice * tiffinCount);

  const lineItems: PricingLine[] = [
    { label: `${quantity ? "Meals" : "Tiffins"} (${tiffinCount} × $${perTiffinPrice.toFixed(2)})`, amount: tiffinSubtotal },
  ];

  // Each add-on qty rides in every tiffin, so it bills per tiffin like the meal.
  let addonSubtotal = 0;
  for (const addon of catalog.addons) {
    const amount = round2(addon.pricePerTiffin * addon.qty * tiffinCount);
    addonSubtotal += amount;
    const qtyLabel = addon.qty > 1 ? ` ×${addon.qty}` : "";
    lineItems.push({ label: `${addon.name}${qtyLabel} (add-on, ${tiffinCount} × $${addon.pricePerTiffin.toFixed(2)})`, amount });
  }
  addonSubtotal = round2(addonSubtotal);

  let deliveryCalc: DeliveryChargeCalculationResult | undefined = undefined;
  let deliveryTotal = 0;
  if (catalog.deliveryChargeConfig) {
    deliveryCalc = calculateDeliveryCharge({
      baseCharge: catalog.deliveryChargeConfig.baseCharge,
      deliveryStrategies: catalog.deliveryChargeConfig.deliveryStrategies,
      deliveryCount: catalog.deliveryChargeConfig.deliveryCount,
      addressTag: catalog.deliveryChargeConfig.addressTag,
      planPrice: tiffinSubtotal,
    });
    deliveryTotal = deliveryCalc.totalDeliveryCharge;
    for (const line of deliveryCalc.lines) {
      lineItems.push(line);
    }
  }

  const subtotal = round2(tiffinSubtotal + addonSubtotal + deliveryTotal);

  const labels = new Map((catalog.discounts ?? []).map((d) => [d.key, d.label]));
  const cadenceDiscount: PricingLine[] = resolveCatalogDiscounts(
    (catalog.discounts ?? []).map((d) => ({ key: d.key, name: d.label, kind: "", percent: d.percent })),
    { subtotal: tiffinSubtotal, maxDiscountPct: catalog.maxDiscountPct ?? APP_DEFAULTS.maxDiscountPct },
  ).lines.map((l) => ({ label: labels.get(l.key)!, amount: l.amount, discountKey: l.key }));
  const allAdjustments = [...adjustments, ...cadenceDiscount, ...deliveryWaiverLines(deliveryCalc, catalog.waivers ?? [])];

  // Coupon hook: resolved discount lines (positive magnitudes) are subtracted; base floored at 0.
  let taxableBase = Math.max(0, round2(subtotal - allAdjustments.reduce((s, a) => s + a.amount, 0)));
  const taxWaiver = taxWaiverLine(taxableBase, taxes, catalog.waivers ?? []);
  if (taxWaiver) {
    allAdjustments.push(taxWaiver);
    taxableBase = round2(taxableBase - taxWaiver.amount);
  }

  const { lines: taxLines, taxTotal } = computeTax(taxableBase, taxes);
  const total = round2(taxableBase + taxTotal);

  return {
    lineItems,
    adjustments: allAdjustments,
    taxLines,
    taxTotal,
    tiffinCount,
    deliveryCount: catalog.deliveryCount,
    perTiffinPrice,
    subtotal,
    total,
    deliveryCharge: deliveryCalc,
  };
}

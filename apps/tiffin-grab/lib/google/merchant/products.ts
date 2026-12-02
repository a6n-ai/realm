import { calculateDeliveryCharge } from "@foundry/delivery";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { listableMealSizes } from "@/lib/catalog/types";
import { isComingSoon, publicPlans } from "@/lib/landing/plan-options";
import { catalogWaivers } from "@/lib/pricing/build-catalog";
import { effectivePrice } from "@/lib/pricing/meal-size-discount";
import { deliveryWaiverLines } from "@/lib/pricing/waivers";
import { trialSendDays } from "@/lib/trial/schedule";

export type MerchantProduct = {
  offerId: string;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  priceMicros: string;
  currency: string;
  shippingMicros: string;
};
export type SkippedSize = { key: string; name: string; reason: string };

type Trial = { maxDays: number | null; weekdays: readonly string[] };

/**
 * The meal sizes TiffinGrab sells right now at a per-tiffin rate, the same ones the public pages show: every
 * size of a public TiffinGrab plan, plus a trial size only while a trial day can send it. HealthGrab plans and
 * custom sizes are never listed.
 */
export function listedSizes(catalog: CatalogSnapshot, trial: Trial) {
  const trialsOn = trial.maxDays != null && trial.maxDays >= 1 && trial.weekdays.length > 0;
  const plans = new Map(
    publicPlans(catalog.plans)
      .filter((p) => p.planType === "tiffin" && !isComingSoon(p.key))
      .map((p) => [p.key, p.name]),
  );
  return listableMealSizes(catalog.mealSizes)
    // The rule quoteTrial applies: a trial size no trial day can send cannot be bought.
    .filter((m) => plans.has(m.planKey) && (!m.trial || (trialsOn && trialSendDays(trial.weekdays, m.servesWeekends, m.allowedDays).length > 0)))
    .map((m) => ({ size: m, key: m.key, trial: m.trial, name: `${m.name} (${plans.get(m.planKey)})`, price: effectivePrice(m.basePrice, m) }));
}

const micros = (amount: number) => String(Math.round(amount * 1_000_000));

/** What the checkout charges to deliver one tiffin, before any optional drop-off the customer picks. */
export function deliveryCharge(catalog: CatalogSnapshot, price: number): number {
  const calc = calculateDeliveryCharge({ baseCharge: catalog.deliveryCharges?.baseCharge ?? 0, planPrice: price });
  const waived = deliveryWaiverLines(calc, catalogWaivers(catalog)).reduce((sum, line) => sum + line.amount, 0);
  return Math.max(0, calc.totalDeliveryCharge - waived);
}

export function buildProducts(input: {
  catalog: CatalogSnapshot;
  trial: Trial;
  currency: string;
  origin: string;
  images: Record<string, string>;
}): { items: MerchantProduct[]; skipped: SkippedSize[] } {
  const items: MerchantProduct[] = [];
  const skipped: SkippedSize[] = [];
  for (const { size, key, name, price, trial } of listedSizes(input.catalog, input.trial)) {
    const image = input.images[key];
    if (!image) {
      skipped.push({ key, name, reason: "No image" });
      continue;
    }
    items.push({
      offerId: key,
      title: trial ? `Trial tiffin: ${name}, 1 meal` : `${name}, 1 tiffin`,
      description: size.description?.trim() || `One ${trial ? "trial " : ""}tiffin: ${size.components.join(", ")}. ${size.kcalMin} to ${size.kcalMax} kcal.`,
      // /subscribe shows no price; /pricing lists every size at its rate, and Google checks the two match.
      link: `${input.origin}/pricing`,
      imageLink: new URL(image, input.origin).href,
      priceMicros: micros(price),
      currency: input.currency,
      shippingMicros: micros(deliveryCharge(input.catalog, price)),
    });
  }
  return { items, skipped };
}

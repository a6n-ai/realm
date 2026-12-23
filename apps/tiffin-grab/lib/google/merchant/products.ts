import { calculateDeliveryCharge } from "@foundry/delivery";
import { BRAND_NAME } from "@/lib/brand";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { listableMealSizes } from "@/lib/catalog/types";
import { isComingSoon, publicPlans } from "@/lib/landing/plan-options";
import { catalogWaivers } from "@/lib/pricing/build-catalog";
import { effectivePrice } from "@/lib/pricing/meal-size-discount";
import { sizePath } from "@/lib/routing/apex";
import { deliveryWaiverLines } from "@/lib/pricing/waivers";
import { trialSendDays } from "@/lib/trial/schedule";
import type { ListingDetails } from "./details";
import { TEMPLATES } from "@/lib/catalog/templates";

/** Google product category "Prepared foods". */
export const DEFAULT_CATEGORY = "5814";

export type MerchantProduct = {
  offerId: string;
  title: string;
  description: string;
  link: string;
  /** Null until an image is uploaded: Google lists the product as missing one, and the next sync adds it. */
  imageLink: string | null;
  brand: string;
  productType: string;
  googleCategory: string;
  priceMicros: string;
  currency: string;
  shippingMicros: string;
};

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
      .filter((p) => TEMPLATES[p.planType].listedOnMainSite && !isComingSoon(p.key))
      .map((p) => [p.key, p.name]),
  );
  return listableMealSizes(catalog.mealSizes)
    // The rule quoteTrial applies: a trial size no trial day can send cannot be bought.
    .filter((m) => plans.has(m.planKey) && (!m.trial || (trialsOn && trialSendDays(trial.weekdays, m.servesWeekends, m.allowedDays).length > 0)))
    .map((m) => ({ size: m, key: m.key, trial: m.trial, plan: plans.get(m.planKey)!, name: `${m.name} (${plans.get(m.planKey)})`, price: effectivePrice(m.basePrice, m) }));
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
  /** Attributes saved on each meal size; whatever is missing keeps its default. */
  details?: Record<string, ListingDetails>;
}): { items: MerchantProduct[] } {
  const items: MerchantProduct[] = [];
  for (const { size, key, name, plan, price, trial } of listedSizes(input.catalog, input.trial)) {
    const image = input.images[key];
    const saved = input.details?.[key] ?? {};
    items.push({
      offerId: key,
      title: saved.title || (trial ? `Trial tiffin: ${name}, 1 meal` : `${name}, 1 tiffin`),
      description: saved.description || size.description?.trim() || `One ${trial ? "trial " : ""}tiffin: ${size.components.join(", ")}. ${size.kcalMin} to ${size.kcalMax} kcal.`,
      // Google wants one page per product showing this price; /subscribe shows none.
      link: saved.link || `${input.origin}${sizePath(key)}`,
      imageLink: image ? new URL(image, input.origin).href : null,
      brand: saved.brand || BRAND_NAME,
      productType: saved.productType || plan,
      googleCategory: saved.googleCategory || DEFAULT_CATEGORY,
      priceMicros: micros(price),
      currency: input.currency,
      shippingMicros: micros(deliveryCharge(input.catalog, price)),
    });
  }
  return { items };
}

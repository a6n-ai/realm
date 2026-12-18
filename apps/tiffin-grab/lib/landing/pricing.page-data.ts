import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { catalogForCategory } from "@/lib/catalog/category-rules";
import { loadImages } from "@/lib/google/merchant/details-store";
import type { PageText } from "@/lib/landing/meta";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { pricingText, shapePricing } from "./pricing.shape";

// Plans live on this page too (/plans redirects here), so the copy names both.
export async function pricingPageText(): Promise<PageText> {
  const [catalog, { currency }] = await Promise.all([loadCatalogSnapshot().then((c) => catalogForCategory(c)), getAppSettings()]);
  return pricingText(catalog, currency);
}

export async function pricingPageData() {
  const [catalog, trialSettings, { currency, maxDiscountPct }, images] = await Promise.all([loadCatalogSnapshot().then((c) => catalogForCategory(c)), getTrialSettings(), getAppSettings(), loadImages()]);
  return shapePricing({ catalog, trialSettings, currency, maxDiscountPct, images });
}

import type { Db } from "@/db/d1/client";
import { catalogForCategory } from "@/lib/catalog/category-rules";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { loadImagesD1 } from "@/lib/google/merchant/details-store.d1";
import type { PageText } from "@/lib/landing/meta";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { pricingText, shapePricing } from "./pricing.shape";

const indian = async (db: Db) => catalogForCategory(await loadCatalogSnapshotCachedD1(db, await getAppSettingsD1(db)));

export async function pricingPageTextD1(db: Db): Promise<PageText> {
  const [catalog, { currency }] = await Promise.all([indian(db), getAppSettingsD1(db)]);
  return pricingText(catalog, currency);
}

export async function pricingPageDataD1(db: Db) {
  const [catalog, trialSettings, { currency, maxDiscountPct }, images] = await Promise.all([indian(db), getTrialSettingsD1(db, null), getAppSettingsD1(db), loadImagesD1(db)]);
  return shapePricing({ catalog, trialSettings, currency, maxDiscountPct, images });
}

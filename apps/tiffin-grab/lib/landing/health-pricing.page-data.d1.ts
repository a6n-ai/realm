import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeHealthPricing } from "./health.shape";

export async function healthPricingPageDataD1(db: Db, organizationId: string | null) {
  const settings = await getAppSettingsD1(db);
  return shapeHealthPricing(await loadCatalogSnapshotD1(db, settings, organizationId), settings.currency);
}

import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { shapeHealthPricing } from "./health.shape";

export async function healthPricingPageData(organizationId: string | null) {
  const [{ currency }, catalog] = await Promise.all([getAppSettings(), loadCatalogSnapshot(organizationId)]);
  return shapeHealthPricing(catalog, currency);
}

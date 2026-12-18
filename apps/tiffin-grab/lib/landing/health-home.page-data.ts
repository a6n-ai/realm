import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { loadHealthDishes } from "@/lib/landing/health-dishes";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { shapeHealthHome } from "./health.shape";

export async function healthHomePageData(orgId: string | null) {
  const [dishes, catalog, { currency }, faqGroups] = await Promise.all([loadHealthDishes(orgId), loadCatalogSnapshot(orgId), getAppSettings(), loadFaqGroups(orgId, "healthgrab")]);
  return shapeHealthHome(dishes, catalog, currency, faqGroups);
}

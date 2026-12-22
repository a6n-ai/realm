import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { loadFaqGroupsD1 } from "@/lib/landing/faq-data.d1";
import { loadHealthDishesD1 } from "@/lib/landing/health-dishes.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeHealthHome } from "./health.shape";

export async function healthHomePageDataD1(db: Db, orgId: string | null) {
  const settings = await getAppSettingsD1(db);
  const [dishes, catalog, faqGroups] = await Promise.all([loadHealthDishesD1(db, orgId), loadCatalogSnapshotCachedD1(db, settings, orgId), loadFaqGroupsD1(db, orgId, "healthgrab")]);
  return shapeHealthHome(dishes, catalog, settings.currency, faqGroups);
}

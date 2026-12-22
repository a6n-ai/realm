import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { publicPagesCache } from "@/lib/landing/public-cache.shared";
import { listClientLocations } from "@/lib/services/organizations.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeLocations } from "./locations.shape";

export async function locationsPageDataD1(db: Db, orgId: string | null) {
  const settings = await getAppSettingsD1(db);
  const [catalog, locations] = await Promise.all([loadCatalogSnapshotCachedD1(db, settings, orgId), publicPagesCache.getOrSet("locations", () => listClientLocations(db))]);
  return shapeLocations(catalog, locations);
}

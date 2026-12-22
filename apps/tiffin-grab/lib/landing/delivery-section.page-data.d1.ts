import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { publicPagesCache } from "@/lib/landing/public-cache.shared";
import { storeOriginD1 } from "@/lib/catalog/zone-match.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeDeliverySection } from "./delivery-section.shape";

export async function deliverySectionDataD1(db: Db, orgId: string | null) {
  const settings = await getAppSettingsD1(db);
  const [catalog, origin] = await Promise.all([loadCatalogSnapshotCachedD1(db, settings, orgId), publicPagesCache.getOrSet(`origin:${orgId ?? "brand"}`, () => storeOriginD1(db, orgId)).catch(() => null)]);
  return shapeDeliverySection(catalog, origin);
}

import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { publicPagesCache } from "@/lib/landing/public-cache";
import { deliveryService } from "@/lib/services/delivery.service";
import { shapeDeliverySection } from "./delivery-section.shape";

export async function deliverySectionData(orgId: string | null) {
  const [catalog, origin] = await Promise.all([loadCatalogSnapshot(orgId), publicPagesCache.getOrSet(`origin:${orgId ?? "brand"}`, () => deliveryService.getStoreOrigin(orgId)).catch(() => null)]);
  return shapeDeliverySection(catalog, origin);
}

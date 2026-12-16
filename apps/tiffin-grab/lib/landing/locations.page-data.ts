import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { publicPagesCache } from "@/lib/landing/public-cache";
import { listClientLocations } from "@/lib/services/organizations.service";
import { shapeLocations } from "./locations.shape";

// Delivery zones are what customers need here; client kitchens stay below for the picker the front door sends
// visitors to when no org resolves.
export async function locationsPageData(orgId: string | null) {
  const [catalog, locations] = await Promise.all([loadCatalogSnapshot(orgId), publicPagesCache.getOrSet("locations", listClientLocations)]);
  return shapeLocations(catalog, locations);
}

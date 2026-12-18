import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { publicPagesCache } from "@/lib/landing/public-cache";
import { db } from "@/db/d1/client";
import { listClientLocations as listClientLocationsD1 } from "@/lib/services/organizations.service.d1";

const listClientLocations = () => listClientLocationsD1(db);
import { shapeLocations } from "./locations.shape";

// Delivery zones are what customers need here; client kitchens stay below for the picker the front door sends
// visitors to when no org resolves.
export async function locationsPageData(orgId: string | null) {
  const [catalog, locations] = await Promise.all([loadCatalogSnapshot(orgId), publicPagesCache.getOrSet("locations", listClientLocations)]);
  return shapeLocations(catalog, locations);
}

import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { hourLabel } from "@/lib/landing/live-figures";
import { publicPagesCache } from "@/lib/landing/public-cache";
import { listFranchiseLocations } from "@/lib/services/organizations.service";

// Delivery zones are what customers need here; franchise kitchens stay below for the picker the front door sends
// visitors to when no org resolves.
export async function locationsPageData(orgId: string | null) {
  const [{ zones, standingCutoffHour }, locations] = await Promise.all([loadCatalogSnapshot(orgId), publicPagesCache.getOrSet("locations", listFranchiseLocations)]);
  // Only what the timetable draws: no catalog ids.
  const areas = zones
    .filter((z) => z.active)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, active, radiusKm, postalPrefixes, slotWindow }) => ({ name, active, radiusKm, postalPrefixes, slotWindow }));
  return { areas, cutoff: standingCutoffHour != null ? hourLabel(standingCutoffHour) : null, locations };
}

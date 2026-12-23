import { ValidationError } from "@foundry/commons";
import { awsPlaceProvider } from "@foundry/places";
import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import type { ZoneLocation } from "@/lib/catalog/zone-match.d1";
import { findZoneWith, storeOriginD1 } from "@/lib/catalog/zone-match.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

/** Postal code or address to a point, for the circle zones. Null when it cannot be found: the zone check then reads as unserved. */
export async function geocodeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
  // persist: false: the point only yields a distance; nothing is stored.
  const hit = await awsPlaceProvider().resolve({ address, persist: false }).catch(() => null);
  return hit ? { lat: hit.lat, lng: hit.lng } : null;
}

/** Refuses an address no active zone serves: orders and saved addresses are for our zones only. */
export async function assertServiceableD1(db: Db, at: ZoneLocation, orgId: string | null = null, geocode: typeof geocodeAddress = geocodeAddress): Promise<void> {
  const { zones } = await loadCatalogSnapshotD1(db, await getAppSettingsD1(db), orgId);
  if ((await findZoneWith({ storeOrigin: (org) => storeOriginD1(db, org), geocode }, zones.filter((z) => z.active), at, orgId)) == null) {
    throw new ValidationError(`We don't deliver to ${at.postalCode} yet. See our delivery areas.`);
  }
}

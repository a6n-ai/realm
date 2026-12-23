import { coveringZones, hasCircleZones, haversineKm, type Zone } from "@foundry/delivery";
import { eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";


export type ZoneEnv = {
  /** Where the kitchen is: a circle zone is measured from here. Null when none is set. */
  storeOrigin(orgId: string | null): Promise<{ lat: number; lng: number } | null>;
  /** Turns an address into a point. Never stores anything; null when it cannot. */
  geocode(address: string): Promise<{ lat: number; lng: number } | null>;
};

/**
 * The zone serving an address: a postal zone match first, else the smallest circle around the store covering it. Geocodes only when
 * circles exist and no postal zone matched, so a postal-only setup never calls the geocoder. `geocode: false` never calls it.
 */
export async function findZoneWith<Z extends Zone>(env: ZoneEnv, zones: Z[], at: ZoneLocation, orgId?: string | null, opts: { geocode?: boolean } = {}): Promise<Z | null> {
  const [postal] = coveringZones({ postalCode: at.postalCode }, zones);
  if (postal) return postal;
  if (opts.geocode === false || !hasCircleZones(zones)) return null;
  const origin = await env.storeOrigin(orgId ?? null);
  if (!origin) return null;
  let point = at.lat != null && at.lng != null ? { lat: at.lat, lng: at.lng } : null;
  if (!point) point = await env.geocode(at.address?.trim() || at.postalCode).catch(() => null);
  if (!point) return null;
  const [circle] = coveringZones({ distanceKm: haversineKm(origin.lat, origin.lng, point.lat, point.lng) }, zones);
  return circle ?? null;
}

/** The client's own store point, else the shared one. */
export async function storeOriginD1(db: Db, orgId: string | null): Promise<{ lat: number; lng: number } | null> {
  const read = async (org: string | null) => {
    const [row] = await db.select({ lat: s.deliveryChargeConfigs.storeLat, lng: s.deliveryChargeConfigs.storeLng }).from(s.deliveryChargeConfigs)
      .where(org ? eq(s.deliveryChargeConfigs.organizationId, org) : isNull(s.deliveryChargeConfigs.organizationId)).limit(1);
    return row?.lat != null && row.lng != null ? { lat: Number(row.lat), lng: Number(row.lng) } : null;
  };
  return (await read(orgId)) ?? (orgId ? read(null) : null);
}

export type ZoneLocation = {
  postalCode: string;
  /** Already-geocoded address, when the caller has one (checkout confirm). */
  lat?: number | null;
  lng?: number | null;
  /** Geocoded only when no postal zone matches and a radius circle exists. */
  address?: string | null;
};

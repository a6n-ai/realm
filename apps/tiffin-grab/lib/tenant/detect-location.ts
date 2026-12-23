"use server";

import { headers } from "@/lib/web/headers";
import { requestIp } from "@/lib/runtime/platform";
import { db } from "@/db/d1/client";
import { listClientLocations as listClientLocationsD1, type ClientLocation } from "@/lib/services/organizations.service.d1";

const listClientLocations = () => listClientLocationsD1(db);

// Only the edge-set header: x-forwarded-for is spoofable.
async function clientIp(): Promise<string | null> {
  const h = await headers();
  return requestIp(h);
}

type IpApiResponse = { status: "success" | "fail"; city?: string };

// ip-api.com free tier: no key, HTTP only (fine — server-to-server, not the
// browser), 45 req/min. Best-effort: any failure just means no suggestion,
// the location picker still works via manual search/pick.
async function lookupCity(ip: string): Promise<string | null> {
  try {
    const res = await fetch(`http://ip-api.com/json/${ip}?fields=status,city`, { signal: AbortSignal.timeout(2000) });
    const data = (await res.json()) as IpApiResponse;
    return data.status === "success" ? (data.city ?? null) : null;
  } catch {
    return null;
  }
}

export async function detectClientByIp(): Promise<ClientLocation | null> {
  const ip = await clientIp();
  if (!ip) return null;
  const [city, locations] = await Promise.all([lookupCity(ip), listClientLocations()]);
  if (!city) return null;
  return locations.find((l) => l.city?.toLowerCase() === city.toLowerCase()) ?? null;
}

export async function listLocationsAction(): Promise<ClientLocation[]> {
  return listClientLocations();
}

import { districtOwners, runsOf } from "@/lib/landing/areas";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { publicPagesCache } from "@/lib/landing/public-cache";
import { deliveryService } from "@/lib/services/delivery.service";
import type { Region } from "@foundry/region-map";
// Built by @foundry/region-map's build-region script; gta.svg beside it is the drawing.
import gta from "@/public/landing/maps/gta.json";

export async function deliverySectionData(orgId: string | null) {
  const [{ zones }, origin] = await Promise.all([loadCatalogSnapshot(orgId), publicPagesCache.getOrSet(`origin:${orgId ?? "brand"}`, () => deliveryService.getStoreOrigin(orgId)).catch(() => null)]);
  const active = zones.filter((z) => z.active).sort((a, b) => a.name.localeCompare(b.name));
  // Each run (delivery window) is a colour: its zones' dots and postal areas share it.
  const runs = runsOf(active);
  const groupOf = new Map(runs.flatMap((r, i) => r.zones.map((z) => [z, i] as const)));
  // Points are geocoded when a zone is saved (deliveryService.saveZone); a zone without one has no dot.
  const areas = active.map((z) => ({ name: z.name, slotWindow: z.slotWindow, group: groupOf.get(z) ?? 0, point: z.lat != null && z.lng != null ? { lat: z.lat, lng: z.lng } : null }));
  const region = gta as Region;
  const districts = [...districtOwners(active, region.districts)].map(([id, z]) => ({ id, group: groupOf.get(z) ?? 0, place: z.name }));
  const rings = active.filter((z) => z.radiusKm != null && z.radiusKm > 0).map((z) => ({ name: z.name, radiusKm: z.radiusKm! }));
  return { origin: origin ? { lat: origin.lat, lng: origin.lng } : null, rings, areas, districts, runs: runs.map((r) => r.label) };
}

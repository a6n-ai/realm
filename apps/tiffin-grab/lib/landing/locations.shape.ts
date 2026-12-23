import type { CatalogSnapshot } from "@/lib/catalog/types";
import { hourLabel } from "@/lib/landing/live-figures";

export function shapeLocations<L>({ zones, standingCutoffHour }: Pick<CatalogSnapshot, "zones" | "standingCutoffHour">, locations: L) {
  // Only what the timetable draws: no catalog ids.
  const areas = zones
    .filter((z) => z.active)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, active, radiusKm, postalPrefixes, slotWindow }) => ({ name, active, radiusKm, postalPrefixes, slotWindow }));
  return { areas, cutoff: standingCutoffHour != null ? hourLabel(standingCutoffHour) : null, locations };
}

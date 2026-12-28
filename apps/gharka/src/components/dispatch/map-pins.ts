import type { MapStop, PinState } from "../../lib/caravan/day-map";

/** Every stop at one point is one pin: two boxes for one tower would otherwise hide each other. */
export type Pin = { key: string; lat: number; lng: number; doubtful: boolean; stops: MapStop[] };

export function pinsOf(stops: MapStop[]): Pin[] {
  const pins = new Map<string, Pin>();
  for (const s of stops) {
    if (!s.point) continue;
    const { lat, lng } = s.point;
    const key = `${lat},${lng}`;
    const pin = pins.get(key) ?? { key, lat, lng, doubtful: false, stops: [] };
    pin.stops.push(s);
    pin.doubtful ||= s.pin === "doubtful";
    pins.set(key, pin);
  }
  return [...pins.values()];
}

// About 220 m each way, so a single pin opens at street level and not at the closest zoom.
const MARGIN = 0.002;

/** South-west and north-east corners as [lng, lat], the order MapLibre takes. */
export function boundsOf(pins: Pin[]): [[number, number], [number, number]] | null {
  if (!pins.length) return null;
  const lats = pins.map((p) => p.lat);
  const lngs = pins.map((p) => p.lng);
  return [
    [Math.min(...lngs) - MARGIN, Math.min(...lats) - MARGIN],
    [Math.max(...lngs) + MARGIN, Math.max(...lats) + MARGIN],
  ];
}

/** Why a stop has no pin, in words for the table under the map. */
export const NO_PIN: Partial<Record<PinState, string>> = {
  pending: "Being looked up",
  not_found: "Address not found",
  unsent: "Not looked up yet",
  no_address: "No address",
};

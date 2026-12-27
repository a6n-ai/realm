import { expect, test } from "vitest";
import type { MapStop } from "../../../lib/caravan/day-map";
import { boundsOf, pinsOf } from "../map-pins";

const at = (deliveryId: string, point: MapStop["point"], pin: MapStop["pin"] = "found") => ({ deliveryId, point, pin }) as MapStop;

test("stops at one building share a pin, and one unsure stop marks it", () => {
  const pins = pinsOf([at("a", { lat: 25, lng: 55 }), at("b", { lat: 25, lng: 55 }, "doubtful"), at("c", { lat: 24, lng: 54 }), at("d", null, "pending")]);
  expect(pins.map((p) => [p.stops.map((s) => s.deliveryId), p.doubtful])).toEqual([[["a", "b"], true], [["c"], false]]);
});

test("the view holds every pin, and a lone pin still has room around it", () => {
  expect(boundsOf([])).toBeNull();
  const [[west, south], [east, north]] = boundsOf(pinsOf([at("a", { lat: 25, lng: 55 })]))!;
  expect(west < 55 && east > 55 && south < 25 && north > 25).toBe(true);
});

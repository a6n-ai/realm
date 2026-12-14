import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { findZoneWith, storeOriginD1, type ZoneEnv } from "../zone-match.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const postal = { publicId: "z1", name: "Postal", active: true, radiusKm: null, postalPrefixes: ["T2T"], slotWindow: null };
const near = { publicId: "z2", name: "Near", active: true, radiusKm: 5, postalPrefixes: [], slotWindow: null };
const far = { publicId: "z3", name: "Far", active: true, radiusKm: 20, postalPrefixes: [], slotWindow: null };
const calls = { geocode: 0 };
const env = (point: { lat: number; lng: number } | null = { lat: 51.0, lng: -114.0 }): ZoneEnv => ({
  storeOrigin: async () => ({ lat: 51.0, lng: -114.0 }),
  geocode: async () => { calls.geocode++; return point; },
});

describe("findZoneWith", () => {
  it("a postal zone wins and never geocodes", async () => {
    calls.geocode = 0;
    expect(await findZoneWith(env(), [postal, near], { postalCode: "T2T 1A1" })).toBe(postal);
    expect(calls.geocode).toBe(0);
  });

  it("falls back to the smallest circle that covers the geocoded point; outside every circle is null", async () => {
    expect(await findZoneWith(env(), [far, near], { postalCode: "T9Z 9Z9" })).toBe(near);
    expect(await findZoneWith(env({ lat: 51.1, lng: -114.0 }), [far, near], { postalCode: "T9Z 9Z9" })).toBe(far); // about 11 km out
    expect(await findZoneWith(env({ lat: 52.5, lng: -114.0 }), [far, near], { postalCode: "T9Z 9Z9" })).toBeNull();
  });

  it("uses a given point without geocoding, skips geocoding when asked, and a failed geocode is not served", async () => {
    calls.geocode = 0;
    expect(await findZoneWith(env(), [near], { postalCode: "T9Z 9Z9", lat: 51.0, lng: -114.0 })).toBe(near);
    expect(await findZoneWith(env(), [near], { postalCode: "T9Z 9Z9" }, null, { geocode: false })).toBeNull();
    expect(calls.geocode).toBe(0);
    expect(await findZoneWith(env(null), [near], { postalCode: "T9Z 9Z9" })).toBeNull();
    expect(await findZoneWith({ ...env(), geocode: async () => { throw new Error("down"); } }, [near], { postalCode: "T9Z 9Z9" })).toBeNull();
  });

  it("postal-only setups never ask for the store origin", async () => {
    let asked = 0;
    await findZoneWith({ ...env(), storeOrigin: async () => { asked++; return null; } }, [postal], { postalCode: "V6B 1A1" });
    expect(asked).toBe(0);
  });
});

describe("storeOriginD1", () => {
  it("reads the client's own point, else the shared one, else null", async () => {
    const k = Math.random().toString(36).slice(2, 8);
    const [own] = await h.db.insert(s.organization).values({ name: `O${k}`, clientCode: `o${k}` } as never).returning();
    const [none] = await h.db.insert(s.organization).values({ name: `N${k}`, clientCode: `n${k}` } as never).returning();
    expect(await storeOriginD1(h.db, none!.id)).toBeNull();
    await h.db.insert(s.deliveryChargeConfigs).values({ storeLat: "51.5", storeLng: "-114.5" } as never);
    expect(await storeOriginD1(h.db, none!.id)).toEqual({ lat: 51.5, lng: -114.5 });
    await h.db.insert(s.deliveryChargeConfigs).values({ organizationId: own!.id, storeLat: "43.6", storeLng: "-79.4" } as never);
    expect(await storeOriginD1(h.db, own!.id)).toEqual({ lat: 43.6, lng: -79.4 });
  });
});

import { describe, expect, it, vi } from "vitest";

const SECRET = "must-not-travel";
vi.mock("../config", () => ({
  googleMerchant: { get: async () => ({ installed: true, accountId: "123", dataSource: "accounts/123/dataSources/1", pushed: ["m1"], syncLog: [], store: {}, pushedAt: {}, storeSavedAt: {}, keyEnvelope: SECRET }) },
  merchantDeps: { canPublish: () => false },
}));
vi.mock("@/lib/google/config", () => ({ googleConnection: { status: async () => ({ installed: true, keyReadable: true, clientEmail: "svc@example.test", keyEnvelope: SECRET }) } }));
vi.mock("@/lib/catalog/load", () => ({ loadCatalogSnapshot: async () => ({ zones: [{ active: true, postalPrefixes: ["M5V", "L4K"] }, { active: false, postalPrefixes: ["H1A"] }] }) }));
vi.mock("@/lib/trial/trial-settings.service", () => ({ getTrialSettings: async () => ({}) }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ currency: "CAD", timezone: "America/Toronto" }) }));
vi.mock("@/lib/routing/apex", () => ({ publicOrigin: () => "https://shop.example.test" }));
vi.mock("../details-store", () => ({ loadDetails: async () => ({}), loadImages: async () => ({ m1: "/api/files/m1.jpg" }) }));
vi.mock("../store-config", () => ({ loadStore: async () => ({ saved: {}, defaults: {}, pushedAt: {}, savedAt: {}, values: {}, ctx: {} }) }));
vi.mock("../products", () => ({ listedSizes: () => [{ key: "m1", name: "Regular", trial: false, price: 10 }], buildProducts: () => ({ items: [] }), deliveryCharge: () => 0 }));

const { googleMerchantPageData } = await import("../settings.page-data");

describe("Google Merchant settings data", () => {
  it("is plain JSON and carries no stored config or key material", async () => {
    const out = await googleMerchantPageData();
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
    expect(JSON.stringify(out)).not.toContain(SECRET);
    expect(out).toMatchObject({ accountId: "123", connected: true, googleReady: true, live: false, listed: 1, lastSync: null });
    expect(out.rows).toMatchObject([{ key: "m1", name: "Regular", imageUrl: "/api/files/m1.jpg", link: "https://shop.example.test/pricing" }]);
    expect(out.values).toContainEqual({ label: "Postal codes served (first characters)", value: "L4K, M5V" });
  });
});

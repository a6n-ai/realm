import { describe, expect, it, vi } from "vitest";

const size = (key: string, patch: Record<string, unknown> = {}) => ({
  publicId: `msz_${key}`, key, name: "5 Item Thali", description: null, planKey: "veg", basePrice: 12, discountType: "none", discountValue: 0,
  trial: false, custom: false, priceable: true, components: ["Sabzi", "Daal"], kcalMin: 650, kcalMax: 900, proteinG: null, servesWeekends: false, ...patch,
});

vi.mock("@/lib/catalog/load", () => ({
  loadCatalogSnapshot: async () => ({
    plans: [{ key: "veg", name: "Veg", description: null, planType: "tiffin" }],
    mealSizes: [size("item5_veg"), size("item5_custom", { custom: true })],
    zones: [{ publicId: "z1", name: "Toronto", radiusKm: null, postalPrefixes: ["M4", "M5"], slotWindow: null, active: true }],
    durations: [{ weeks: 2 }, { weeks: 1 }],
    deliveryCharges: { baseCharge: 2.5, deliveryStrategies: [] },
  }),
}));
// Single quotes keep this file out of the db project (vitest.config scans for the import): nothing here reaches Postgres.
vi.mock('@/lib/trial/trial-settings.service', () => ({ getTrialSettings: async () => ({ maxDays: null, weekdays: [] }) }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ currency: "CAD" }), getMoneyFormatter: async () => (n: number) => `$${n.toFixed(2)}` }));
vi.mock("@/lib/google/merchant/details-store", () => ({ loadDetails: async () => ({}), loadImages: async () => ({ item5_veg: "/api/files/public/merchant/a.jpg" }) }));

import { isNotFound } from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";
import { AppCurrencyProvider } from "@/components/app-currency";
import SizePage, { generateMetadata } from "../pricing/[size]/page";

const params = (key: string) => ({ params: Promise.resolve({ org: "brand", size: key }) });

describe("meal size page", () => {
  it("shows what the Merchant listing says: title, photo, price, delivery, and the subscribe form with the size picked", async () => {
    const html = renderToStaticMarkup(<AppCurrencyProvider currency="CAD">{await SizePage(params("item5_veg"))}</AppCurrencyProvider>);
    expect(html).toContain("5 Item Thali (Veg), 1 tiffin");
    expect(html).toContain("/api/files/public/merchant/a.jpg");
    expect(html).toContain("$12.00");
    expect(html).toContain("$2.50 a tiffin");
    expect(html).toContain('href="/subscribe?p=veg&amp;m=msz_item5_veg"');
    // The listed price is per tiffin, so the page says what the smallest plan costs.
    expect(html).toMatch(/Smallest plan: \d+ tiffins for 1 week, \$\d+\.\d{2} before tax/);
    expect(html).toContain('href="/refund-policy"');
    // Back lands on this size's row in the list, not at the top of it.
    expect(html).toContain('href="/pricing#size-item5_veg"');
    expect(html).toContain('"@type":"Product"');
    // The schema names the prefixes the zones cover, not the whole country.
    expect(html).toContain('"postalCodePrefix":"M4"');
    expect(html).not.toContain('"shippingDestination":{"@type":"DefinedRegion","addressCountry":"CA"}');
    expect((await generateMetadata(params("item5_veg"))).alternates).toEqual({ canonical: "/pricing/item5_veg" });
  });

  it.each(["nope", "item5_custom"])("is a 404 for %s, which is not listed", async (key) => {
    await expect(SizePage(params(key))).rejects.toSatisfy(isNotFound);
  });
});

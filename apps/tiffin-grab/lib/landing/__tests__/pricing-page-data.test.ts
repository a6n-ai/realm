// @vitest-db
import { describe, expect, it } from "vitest";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { listedSizes } from "@/lib/google/merchant/products";
import { effectivePrice } from "@/lib/pricing";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { healthHomePageData } from "../health-home.page-data";
import { healthMenuPageData } from "../health-menu.page-data";
import { healthPricingPageData } from "../health-pricing.page-data";
import { pricingPageData } from "../pricing.page-data";
import { sizePageData } from "../size.page-data";

const onTheWire = (data: unknown) => expect(JSON.parse(JSON.stringify(data))).toEqual(data);

describe("pricing page data", () => {
  it("prices every size as the catalog does, and sends no row ids", async () => {
    const [data, catalog] = await Promise.all([pricingPageData(), loadCatalogSnapshot()]);
    onTheWire(data);
    const sizes = data.plans.flatMap((p) => p.sizes);
    expect(sizes.length).toBeGreaterThan(0);
    for (const m of sizes) {
      const real = catalog.mealSizes.find((x) => x.publicId === m.publicId)!;
      expect(effectivePrice(m.basePrice, m)).toBe(effectivePrice(real.basePrice, real));
      expect(m).not.toHaveProperty("id");
      expect(m).not.toHaveProperty("planId");
    }
    for (const p of data.plans) expect(p).not.toHaveProperty("id");
  });

  it("answers a listed size with the Merchant listing's price, and an unknown one with nothing", async () => {
    const [catalog, trial] = await Promise.all([loadCatalogSnapshot(), getTrialSettings()]);
    const listed = listedSizes(catalog, trial)[0]!;
    const found = (await sizePageData(listed.key))!;
    onTheWire(found);
    expect(effectivePrice(found.size.basePrice, found.size)).toBe(listed.price);
    expect(found.size).not.toHaveProperty("id");
    expect(await sizePageData("no-such-size")).toBeNull();
  });

  it("is plain wire data for HealthGrab's pages", async () => {
    for (const data of await Promise.all([healthHomePageData(null), healthMenuPageData(null), healthPricingPageData(null)])) onTheWire(data);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { like } from "drizzle-orm";
import { db } from "@/db/client";
import { discounts } from "@/db/schema";
import { dropOffCatalog } from "@/lib/catalog/drop-off";
import { invalidateCatalogSnapshot, loadCatalogSnapshot } from "@/lib/catalog/load";
import { toClientCatalog, type CatalogSnapshot } from "@/lib/catalog/types";
import { buildPricingCatalog, catalogWaivers } from "../build-catalog";
import { priceSubscription } from "../engine";

// Review Focus 5: another food category's rules must not reach an Indian price, deal figure or offer.
const PFX = "tfoodcat";

const clear = async () => {
  await db.delete(discounts).where(like(discounts.key, `${PFX}%`));
  await invalidateCatalogSnapshot();
};

function vegQuote(snapshot: CatalogSnapshot) {
  const size = snapshot.mealSizes.find((m) => m.key === "small_thali")!;
  const selections = { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: "2030-01-07" };
  return { size: { basePrice: size.basePrice, discountType: size.discountType, discountValue: size.discountValue }, price: priceSubscription(selections, buildPricingCatalog(snapshot, selections)) };
}
const figures = (s: CatalogSnapshot) => ({ quote: vegQuote(s), deals: s.deals, waivers: catalogWaivers(s), offers: dropOffCatalog(toClientCatalog(s).deliveryCharges, s.waivers).offers });

describe("another food category's discount rows", () => {
  beforeAll(clear);
  afterAll(clear);

  it("change nothing about an Indian quote, deal table or offer", async () => {
    const before = figures(await loadCatalogSnapshot());
    const size = (await loadCatalogSnapshot()).mealSizes.find((m) => m.key === "small_thali")!;
    const row = { foodCategory: "healthy", active: true };
    await db.insert(discounts).values([
      { ...row, key: `${PFX}_duration`, name: "Health weeks", kind: "duration", percent: "50" },
      { ...row, key: `${PFX}_delivery`, name: "Health tier", kind: "delivery", percent: "20", minEatingDays: 2 },
      { ...row, key: `${PFX}_waiver`, name: "Health free delivery", kind: "waiver_delivery", percent: "100" },
      { ...row, key: `${PFX}_size`, name: "Health size", kind: "meal_size", percent: "30", targetId: size.id },
    ]);
    await invalidateCatalogSnapshot();
    const after = await loadCatalogSnapshot();
    expect(after.discounts!.filter((d) => d.foodCategory === "healthy")).toHaveLength(2);
    expect(after.waivers!.map((w) => w.foodCategory)).toContain("healthy");
    expect(figures(after)).toEqual(before);
  });

  it("a Health meal tier changes no deal figure while the deal table passes no meal count", async () => {
    const before = (await loadCatalogSnapshot()).deals;
    await db.insert(discounts).values({ key: `${PFX}_meals`, name: "Health 20 meals", kind: "duration", percent: "6", foodCategory: "healthy", minTiffins: 20, active: true });
    await invalidateCatalogSnapshot();
    expect((await loadCatalogSnapshot()).deals).toEqual(before);
  });
});

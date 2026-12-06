import { describe, expect, it } from "vitest";
import { catalogForCategory } from "@/lib/catalog/category-rules";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { buildFacts } from "../site-facts";
import { biggestDurationOff, deliveryIsFree, lowestRate, trialOffer } from "../live-figures";
import { promoSavings } from "../savings";

const size = (o: Record<string, unknown>) => ({
  id: BigInt(1), publicId: "msz", key: "k", name: "Size", description: null, planId: BigInt(1), planKey: "veg", tier: "budget", components: [], items: [],
  kcalMin: 1, kcalMax: 2, proteinG: null, carbsG: null, fatG: null, basePrice: 20, discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, servesWeekends: true, ...o,
});
const freq = (key: string, weekdays: string[], foodCategory: string) => ({ id: BigInt(9), publicId: `frq_${key}`, key, name: key, daysPerWeek: weekdays.length, weekdays, foodCategory });
const row = (key: string, foodCategory: string, percent: number) => ({ key, name: key, kind: "duration" as const, targetPublicId: null, percent, minWeeks: 4, minEatingDays: null, minTiffins: null, foodCategory });
const dc = { baseCharge: 5, deliveryStrategies: [], strategyGroups: [], addressTags: [], strategyConnections: [] };

const indianOnly = {
  plans: [{ key: "veg", name: "Veg", description: "", foodCategory: "tiffin", planType: "tiffin", offeredSlots: ["lunch"] }],
  mealSizes: [size({ publicId: "msz_t", key: "t", basePrice: 20 }), size({ publicId: "msz_tt", key: "tt", basePrice: 12, trial: true })],
  frequencies: [freq("5_day", ["mon", "tue", "wed", "thu", "fri"], "tiffin")],
  durations: [{ id: BigInt(3), publicId: "dur_8", weeks: 8 }],
  zones: [],
  discounts: [row("indian10", "tiffin", 10)],
  waivers: [],
  deliveryCharges: dc,
  foodCategories: [{ key: "tiffin", name: "Indian", template: "tiffin", ordering: "days", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null }],
  maxDiscountPct: 25,
} as unknown as CatalogSnapshot;

const withHealth = {
  ...indianOnly,
  plans: [...indianOnly.plans, { key: "health", name: "Health", description: "", foodCategory: "healthy", planType: "healthy", offeredSlots: ["lunch"] }],
  mealSizes: [...indianOnly.mealSizes, size({ publicId: "msz_h", key: "h", planKey: "health", basePrice: 9 }), size({ publicId: "msz_ht", key: "ht", planKey: "health", basePrice: 5, trial: true })],
  frequencies: [...indianOnly.frequencies, freq("fx_sun", ["sun"], "healthy")],
  discounts: [...indianOnly.discounts!, row("health20", "healthy", 20)],
  foodCategories: [...indianOnly.foodCategories!, { key: "healthy", name: "Health", template: "healthy", ordering: "quantity", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: 0 }],
} as unknown as CatalogSnapshot;

const settings = { maxDays: 3, weekdays: ["mon", "tue", "wed"] };

describe("Health rows in the snapshot", () => {
  it("change no Indian figure", () => {
    expect(lowestRate(withHealth)).toBe(lowestRate(indianOnly));
    expect(lowestRate(withHealth)).toBe(20);
    expect(deliveryIsFree(withHealth)).toBe(false);
    expect(deliveryIsFree(withHealth, "healthy")).toBe(true);
    expect(biggestDurationOff(withHealth)).toBe(biggestDurationOff(indianOnly));
    expect(biggestDurationOff(withHealth)).toBe(10);
    expect(promoSavings(withHealth, null, "CAD")).toEqual(promoSavings(indianOnly, null, "CAD"));
    expect(trialOffer(withHealth, settings)).toEqual(trialOffer(indianOnly, settings));
    expect(trialOffer(withHealth, settings)?.rate).toBe(12);
    expect(buildFacts(withHealth, "CAD", settings)).toEqual(buildFacts(indianOnly, "CAD", settings));
  });

  it("catalogForCategory keeps only that category's rows", () => {
    const h = catalogForCategory(withHealth, "healthy");
    expect(h.plans.map((p) => p.key)).toEqual(["health"]);
    expect(h.mealSizes.map((m) => m.key)).toEqual(["h", "ht"]);
    expect(h.frequencies.map((f) => f.key)).toEqual(["fx_sun"]);
    expect(h.discounts?.map((d) => d.key)).toEqual(["health20"]);
    expect(h.durations).toBe(withHealth.durations);
    expect(catalogForCategory(withHealth).plans.map((p) => p.key)).toEqual(["veg"]);
  });
});

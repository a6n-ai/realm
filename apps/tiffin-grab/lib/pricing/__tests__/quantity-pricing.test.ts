import { describe, expect, it } from "vitest";
import { buildPricingCatalog } from "../build-catalog";
import { priceSubscription } from "../engine";
import { onlyOnMessage } from "@/lib/deliveries/schedule/delivery-days";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import type { PricingSelections } from "../types";

const meal = (over: Record<string, unknown> = {}) => ({
  id: BigInt(1), publicId: "msz_h", key: "h", name: "Health meal", description: null, planId: BigInt(1), planKey: "health", tier: "budget", components: [], items: [],
  kcalMin: 1, kcalMax: 2, proteinG: null, carbsG: null, fatG: null, basePrice: 15, discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, servesWeekends: true, ...over,
});
const tiffinSize = { ...meal({ publicId: "msz_t", key: "t", planKey: "veg", basePrice: 9 }) };
const freq = (key: string, weekdays: string[], foodCategory = "healthy") => ({ id: BigInt(9), publicId: `frq_${key}`, key, name: key, daysPerWeek: weekdays.length, weekdays, foodCategory });
const cat = (key: string, template: string, over: Record<string, unknown> = {}) => ({ key, name: key, template, ordering: template === "healthy" ? "quantity" : "days", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null, ...over });

const snap = (over: Partial<CatalogSnapshot> = {}): CatalogSnapshot => ({
  plans: [{ key: "veg", foodCategory: "tiffin" }, { key: "health", foodCategory: "healthy" }] as never,
  mealSizes: [meal(), tiffinSize] as never,
  frequencies: [freq("sun_wed", ["wed", "sun"]), freq("mwf3", ["mon", "wed", "fri"]), freq("sun", ["sun"]), freq("5_day", ["mon", "tue", "wed", "thu", "fri"], "tiffin")] as never,
  durations: [{ id: BigInt(3), publicId: "dur_4", weeks: 4 }],
  zones: [],
  foodCategories: [cat("tiffin", "tiffin"), cat("healthy", "healthy")] as never,
  maxDiscountPct: 25,
  ...over,
});

const base: PricingSelections = {
  mealSizeId: "msz_h", frequencyKey: "sun_wed", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false,
  durationWeeks: 4, startDate: "2026-06-23", unitsPerDelivery: [3, 4],
};

describe("meal plan pricing", () => {
  it("7 meals a week over 4 weeks bills 28 meals at the meal price", () => {
    const r = priceSubscription(base, buildPricingCatalog(snap(), base));
    expect(r.lineItems[0]).toEqual({ label: "Meals (28 × $15.00)", amount: 420 });
    expect(r.tiffinCount).toBe(28);
    expect(r.deliveryCount).toBe(8);
  });

  it.each([
    [{ persons: 2 }, "A meal plan is for one person"],
    [{ addonSelections: [{ key: "raita", qty: 1 }] }, "A meal plan can't take add-ons"],
    [{ unitsPerDelivery: [7] }, "Choose meals for each delivery day"],
    [{ unitsPerDelivery: [0, 7] }, "Each delivery needs at least 1 meal"],
    [{ unitsPerDelivery: [1, 0.5] }, "Meals must be whole numbers"],
    [{ unitsPerDelivery: [10, 10] }, "Pick 2 to 14 meals a week"],
    [{ unitsPerDelivery: undefined }, "Choose meals for each delivery day"],
  ])("refuses %o", (over, msg) => {
    expect(() => buildPricingCatalog(snap(), { ...base, ...over } as PricingSelections)).toThrow(msg);
  });

  it("refuses a 3-day Health option", () => {
    expect(() => buildPricingCatalog(snap(), { ...base, frequencyKey: "mwf3", unitsPerDelivery: [2, 2, 2] })).toThrow("Meal plans deliver 1 or 2 days a week");
  });

  it("refuses an option day the meal size does not allow", () => {
    const s = snap({ mealSizes: [meal({ allowedDays: ["sun"] })] as never });
    expect(() => buildPricingCatalog(s, base)).toThrow(onlyOnMessage(["sun"]));
  });

  it("uses the category's own limits", () => {
    const s = snap({ foodCategories: [cat("tiffin", "tiffin"), cat("healthy", "healthy", { maxUnitsPerWeek: 6 })] as never });
    expect(() => buildPricingCatalog(s, base)).toThrow("Pick 2 to 6 meals a week");
  });

  it("the Health delivery charge is its own; 0 is free; null is the shared one", () => {
    const dc = { baseCharge: 5, deliveryStrategies: [], strategyGroups: [], addressTags: [], strategyConnections: [] } as never;
    const charge = (baseDeliveryCharge: number | null) =>
      buildPricingCatalog(snap({ deliveryCharges: dc, foodCategories: [cat("tiffin", "tiffin"), cat("healthy", "healthy", { baseDeliveryCharge })] as never }), base).deliveryChargeConfig?.baseCharge;
    expect(charge(3)).toBe(3);
    expect(charge(0)).toBe(0);
    expect(charge(null)).toBe(5);
  });

  it("the highest meal tier of Health applies and Indian rows never do", () => {
    const row = (key: string, foodCategory: string, percent: number, minTiffins: number | null) => ({ key, name: key, kind: "duration", targetPublicId: null, percent, minWeeks: null, minEatingDays: null, minTiffins, foodCategory });
    const s = snap({ discounts: [row("t20", "healthy", 3, 20), row("t40", "healthy", 6, 40), row("indian", "tiffin", 5, null)] as never });
    expect(buildPricingCatalog(s, base).discounts).toEqual([{ key: "t20", label: "t20 (3%)", percent: 3 }]);
    expect(buildPricingCatalog(s, { ...base, unitsPerDelivery: [1, 1] }).discounts?.map((d) => d.key)).toEqual([]);
  });

  it("a days plan that sends a split is refused", () => {
    const t: PricingSelections = { ...base, mealSizeId: "msz_t", frequencyKey: "5_day", unitsPerDelivery: [5] };
    expect(() => buildPricingCatalog(snap(), t)).toThrow("A plan by eating days has no meal split");
  });

  it("an Indian days plan still prices as Tiffins", () => {
    const t: PricingSelections = { ...base, mealSizeId: "msz_t", frequencyKey: "5_day", unitsPerDelivery: undefined };
    expect(priceSubscription(t, buildPricingCatalog(snap(), t)).lineItems[0]!.label).toBe("Tiffins (20 × $9.00)");
  });
});

import { describe, expect, it } from "vitest";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { FIXED_PERSONS, firstBlockedStep, scheduleError, selectableFrequencies } from "@/lib/wizard/selections";
import { mealPrefill, renewMealSplit, renewPageMode, renewSelections, type RenewSource } from "../renew-selections";

const catalog: ClientCatalogSnapshot = {
  plans: [{ publicId: "pln_veg", key: "veg", name: "Veg", description: "Veg plan", planType: "tiffin", foodCategory: "tiffin", offeredSlots: ["lunch"], allowedStartDays: ["mon"] }],
  mealSizes: [
    {
      publicId: "msz_maha", key: "maharaja", name: "Maharaja", description: null, planKey: "veg", tier: "premium",
      components: [], items: [], kcalMin: 400, kcalMax: 600, proteinG: null, carbsG: null, fatG: null,
      basePrice: 10, discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, servesWeekends: true,
    },
  ],
  frequencies: [{ publicId: "frq_5", key: "5_day", name: "5 day", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], foodCategory: "tiffin" }],
  durations: [{ publicId: "dur_1", weeks: 1 }, { publicId: "dur_2", weeks: 2 }, { publicId: "dur_4", weeks: 4 }],
  zones: [],
};

const src: RenewSource = {
  planKey: "veg", mealSizePublicId: "msz_maha", frequencyKey: "5_day",
  eatingDays: ["mon", "tue", "wed", "thu", "fri"], durationWeeks: 4, trialLength: null, ordering: "days", unitsPerDelivery: null,
};
const start = "2026-11-02";

describe("renewSelections", () => {
  it("carries the prior plan over and fills the fixed fields", () => {
    const s = renewSelections(catalog, src, start)!;
    expect(s).toMatchObject({
      planKey: "veg", mealSizeId: "msz_maha", frequencyKey: "5_day", durationWeeks: 4, startDate: start,
      eatingDays: src.eatingDays, persons: FIXED_PERSONS, addonSelections: [], mealSlots: ["lunch"],
      includeSaturday: false, includeSunday: false,
    });
    expect(firstBlockedStep(catalog, s)).toBeNull();
  });

  it("sets weekend flags from eating days", () => {
    const wk = { ...catalog, frequencies: [{ publicId: "frq_7", key: "7_day", name: "7 day", daysPerWeek: 7, weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], foodCategory: "tiffin" }] };
    const s = renewSelections(wk, { ...src, frequencyKey: "7_day", eatingDays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] }, start)!;
    expect(s.includeSaturday).toBe(true);
    expect(s.includeSunday).toBe(true);
  });

  it("offers no one-tap renew for a meal plan, however usable the rest looks", () => {
    expect(renewSelections(catalog, { ...src, ordering: "quantity", unitsPerDelivery: [7] }, start)).toBeNull();
  });

  it("returns null for a trial", () => {
    expect(renewSelections(catalog, { ...src, trialLength: 3 }, start)).toBeNull();
  });

  it("returns null when the meal size is not listable for the plan", () => {
    expect(renewSelections(catalog, { ...src, mealSizePublicId: "msz_gone" }, start)).toBeNull();
    expect(renewSelections(catalog, { ...src, mealSizePublicId: null }, start)).toBeNull();
  });

  it("returns null when the frequency is not selectable", () => {
    expect(renewSelections(catalog, { ...src, frequencyKey: "mwf" }, start)).toBeNull();
  });

  it("legacy order with no stored days takes the frequency's weekdays", () => {
    for (const eatingDays of [null, []]) {
      const s = renewSelections(catalog, { ...src, eatingDays }, start)!;
      expect(s.eatingDays).toEqual(["mon", "tue", "wed", "thu", "fri"]);
      expect(firstBlockedStep(catalog, s)).toBeNull();
    }
  });

  it("legacy order drops weekend days the meal size does not serve", () => {
    const cat = {
      ...catalog,
      mealSizes: [{ ...catalog.mealSizes[0], servesWeekends: false }],
      frequencies: [{ publicId: "frq_7", key: "7_day", name: "7 day", daysPerWeek: 7, weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], foodCategory: "tiffin" }],
    } as ClientCatalogSnapshot;
    const s = renewSelections(cat, { ...src, frequencyKey: "7_day", eatingDays: null }, start)!;
    expect(s.eatingDays).toEqual(["mon", "tue", "wed", "thu", "fri"]);
    expect(s.includeSaturday).toBe(false);
  });

  it("legacy order stays null when the frequency is not selectable", () => {
    expect(renewSelections(catalog, { ...src, frequencyKey: "mwf", eatingDays: null }, start)).toBeNull();
  });

  it("snaps an unoffered duration to the closest, ties going down", () => {
    const cat = { ...catalog, durations: [{ publicId: "a", weeks: 1 }, { publicId: "b", weeks: 2 }, { publicId: "c", weeks: 4 }] };
    expect(renewSelections(cat, { ...src, durationWeeks: 3 }, start)!.durationWeeks).toBe(2);
    expect(renewSelections(cat, { ...src, durationWeeks: 7 }, start)!.durationWeeks).toBe(4);
  });
});

describe("renewPageMode", () => {
  it("is quick only with no quote params, no full flag and prior data", () => {
    expect(renewPageMode({ quoteParams: false, full: false, data: {} })).toBe("quick");
    expect(renewPageMode({ quoteParams: true, full: false, data: {} })).toBe("wizard");
    expect(renewPageMode({ quoteParams: false, full: true, data: {} })).toBe("wizard");
    expect(renewPageMode({ quoteParams: false, full: false, data: null })).toBe("wizard");
  });
});

describe("meal size allowed days (non-veg only, Tue/Thu veg-only)", () => {
  const mwf = { publicId: "frq_mwf", key: "mwf", name: "MWF", daysPerWeek: 3, weekdays: ["mon", "wed", "fri"], foodCategory: "tiffin" };
  const limited: ClientCatalogSnapshot = {
    ...catalog,
    mealSizes: [{ ...catalog.mealSizes[0]!, allowedDays: ["mon", "wed", "fri"] }],
    frequencies: [...catalog.frequencies, mwf],
  };
  it("an old Mon-Fri plan on a limited size isn't renewed in one tap: the full builder opens", () => {
    expect(renewSelections(limited, src, start)).toBeNull();
  });
  it("a fitting MWF plan on the same size still renews in one tap", () => {
    const s = renewSelections(limited, { ...src, frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"] }, start)!;
    expect(s.frequencyKey).toBe("mwf");
    expect(firstBlockedStep(limited, s)).toBeNull();
  });
  it("the builder offers only fitting frequencies and blocks a Tue eating day", () => {
    const s = renewSelections(limited, { ...src, frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"] }, start)!;
    expect(selectableFrequencies(limited, s).map((f) => f.key)).toEqual(["mwf"]);
    expect(scheduleError(limited, { ...s, eatingDays: ["mon", "tue", "wed"] })).toBe("This meal is only made on Mon, Wed and Fri");
    expect(scheduleError(limited, { ...s, frequencyKey: "5_day" })).toBe("This meal is only made on Mon, Wed and Fri");
  });
});

describe("renewMealSplit", () => {
  const withHealth = (max: number | null) => ({
    ...catalog,
    plans: [...catalog.plans, { publicId: "pln_h", key: "health", name: "Health", description: "", planType: "healthy", foodCategory: "healthy", offeredSlots: ["lunch"], allowedStartDays: ["sun"] }],
    mealSizes: [...catalog.mealSizes, { ...catalog.mealSizes[0], publicId: "msz_h", key: "meal", planKey: "health" }],
    frequencies: [...catalog.frequencies, { publicId: "frq_sw", key: "sun_wed", name: "Sun, Wed", daysPerWeek: 2, weekdays: ["sun", "wed"], foodCategory: "healthy" }],
    foodCategories: [{ key: "healthy", name: "Health", template: "healthy", ordering: "quantity", minUnitsPerWeek: null, maxUnitsPerWeek: max, baseDeliveryCharge: null }],
  }) as unknown as ClientCatalogSnapshot;
  const mealSrc = (split: number[], over: Partial<RenewSource> = {}): RenewSource => ({
    planKey: "health", mealSizePublicId: "msz_h", frequencyKey: "sun_wed", eatingDays: null, durationWeeks: 2, trialLength: null, ordering: "quantity", unitsPerDelivery: split, ...over,
  });

  it("carries the split and checks it against today's limits", () => {
    expect(renewMealSplit(withHealth(null), mealSrc([4, 3]))).toEqual({ unitsPerDelivery: [4, 3], splitError: null });
    expect(renewMealSplit(withHealth(6), mealSrc([4, 3]))!.splitError).toBe("Pick 2 to 6 meals a week");
  });
  it("is null for a days source, a trial, or a plan, size or option the catalog no longer has", () => {
    expect(renewMealSplit(withHealth(null), src)).toBeNull();
    expect(renewMealSplit(withHealth(null), mealSrc([4, 3], { trialLength: 1 }))).toBeNull();
    expect(renewMealSplit(withHealth(null), mealSrc([4, 3], { planKey: "gone" }))).toBeNull();
    expect(renewMealSplit(withHealth(null), mealSrc([4, 3], { mealSizePublicId: "msz_gone" }))).toBeNull();
    expect(renewMealSplit(withHealth(null), mealSrc([4, 3], { frequencyKey: "gone" }))).toBeNull();
  });
});

describe("mealPrefill", () => {
  const withHealth = (max: number | null) => ({
    ...catalog,
    plans: [...catalog.plans, { publicId: "pln_h", key: "health", name: "Health", description: "", planType: "healthy", foodCategory: "healthy", offeredSlots: ["lunch"], allowedStartDays: ["sun"] }],
    mealSizes: [...catalog.mealSizes, { ...catalog.mealSizes[0], publicId: "msz_h", key: "meal", planKey: "health" }],
    frequencies: [...catalog.frequencies, { publicId: "frq_sw", key: "sun_wed", name: "Sun, Wed", daysPerWeek: 2, weekdays: ["wed", "sun"], foodCategory: "healthy" }],
    foodCategories: [{ key: "healthy", name: "Health", template: "healthy", ordering: "quantity", minUnitsPerWeek: null, maxUnitsPerWeek: max, baseDeliveryCharge: null }],
  }) as unknown as ClientCatalogSnapshot;
  const mealSrc = (split: number[], over: Partial<RenewSource> = {}): RenewSource => ({
    planKey: "health", mealSizePublicId: "msz_h", frequencyKey: "sun_wed", eatingDays: null, durationWeeks: 2, trialLength: null, ordering: "quantity", unitsPerDelivery: split, ...over,
  });

  it("carries the split and no eating days", () => {
    expect(mealPrefill(withHealth(null), mealSrc([4, 3]))).toMatchObject({
      planKey: "health", mealSizeId: "msz_h", frequencyKey: "sun_wed", durationWeeks: 2, unitsPerDelivery: [4, 3], eatingDays: [],
    });
  });
  it("refits a split today's limits refuse", () => {
    expect(mealPrefill(withHealth(6), mealSrc([4, 3]))!.unitsPerDelivery).toEqual([3, 3]);
  });
  it("is null for a days source and a trial", () => {
    expect(mealPrefill(withHealth(null), src)).toBeNull();
    expect(mealPrefill(withHealth(null), mealSrc([4, 3], { trialLength: 1 }))).toBeNull();
  });
});

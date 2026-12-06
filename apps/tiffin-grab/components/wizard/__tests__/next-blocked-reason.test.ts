import { describe, expect, it } from "vitest";
import { firstBlockedStep, initialSelections, nextBlockedReason, type WizardSelections } from "@/lib/wizard/selections";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";

const catalog = {
  frequencies: [{ publicId: "f1", key: "mwf", name: "mwf", daysPerWeek: 3, weekdays: ["mon", "wed", "fri"] }],
  minTiffinsPerWeek: 3,
  maxTiffinsPerWeek: 7,
} as unknown as ClientCatalogSnapshot;
const sel = (over: Partial<WizardSelections> = {}): WizardSelections => ({ ...initialSelections, ...over });

describe("nextBlockedReason", () => {
  it("baseline: asks for a plan until one is chosen", () => {
    expect(nextBlockedReason(0, catalog, sel({ planKey: null }))).toMatch(/baseline plan/i);
    expect(nextBlockedReason(0, catalog, sel({ planKey: "veg" }))).toBeNull();
  });

  it("bundle: asks for a meal size", () => {
    expect(nextBlockedReason(1, catalog, sel({ mealSizeId: "" }))).toMatch(/pick a size/i);
    expect(nextBlockedReason(1, catalog, sel({ mealSizeId: "msz_1" }))).toBeNull();
  });

  it("schedule: explains what is missing or out of range", () => {
    expect(nextBlockedReason(2, catalog, sel({ frequencyKey: "" }))).toMatch(/delivery/i);
    expect(nextBlockedReason(2, catalog, sel({ frequencyKey: "mwf", eatingDays: ["mon"] }))).toMatch(/between 3 and 7/i);
    expect(nextBlockedReason(2, catalog, sel({ frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"] }))).toBeNull();
  });

  it("trial skips schedule and asks for a day count", () => {
    const trialCatalog = {
      ...catalog,
      mealSizes: [{ publicId: "msz_trial", trial: true }],
    } as unknown as ClientCatalogSnapshot;
    expect(nextBlockedReason(3, trialCatalog, sel({ mealSizeId: "msz_trial", startDate: "2026-10-05" }))).toMatch(/trial days/i);
    expect(nextBlockedReason(3, trialCatalog, sel({ mealSizeId: "msz_trial", trialDays: 2, startDate: "2026-10-05" }))).toBeNull();
  });

  it("start & commitment: asks for a start date", () => {
    expect(nextBlockedReason(3, catalog, sel({ mealSizeId: "msz_1", startDate: "" }))).toMatch(/start date/i);
    expect(nextBlockedReason(3, catalog, sel({ mealSizeId: "msz_1", startDate: "2026-10-05" }))).toBeNull();
    expect(nextBlockedReason(3, catalog, sel({ mealSizeId: "", startDate: "2026-10-05" }))).toMatch(/meal size/i);
  });
});

describe("Indian schedule reasons (pinned before the Health form)", () => {
  const full = sel({ planKey: "veg", mealSizeId: "msz_1", frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"], durationWeeks: 4, startDate: "2026-10-05" });
  const half = sel({ planKey: "veg", mealSizeId: "msz_1", frequencyKey: "mwf", eatingDays: ["mon"] });
  const reasons = (s: WizardSelections) => [0, 1, 2, 3].map((n) => nextBlockedReason(n, catalog, s));

  it("pins the Indian schedule reasons", () => {
    expect(reasons(sel())).toEqual([
      "Choose a baseline plan to continue.",
      "Pick a size to see your price.",
      "Choose a delivery frequency.",
      "Pick a meal size on the Bundle step to continue.",
    ]);
    expect(reasons(half)).toEqual([null, null, "Pick between 3 and 7 eating days a week.", "Choose a start date to continue."]);
    expect(reasons(full)).toEqual([null, null, null, null]);
  });
});

describe("meal carts", () => {
  const meals = {
    foodCategories: [{ key: "healthy", template: "healthy", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null }],
    plans: [{ publicId: "pln_fx", key: "fx", name: "Fx", foodCategory: "healthy" }],
    mealSizes: [{ publicId: "msz_fx", planKey: "fx", trial: false }, { publicId: "msz_trial", planKey: "fx", trial: true }],
    frequencies: [
      { publicId: "f1", key: "sun_wed", name: "Sun and Wed", daysPerWeek: 2, weekdays: ["sun", "wed"], foodCategory: "healthy" },
      { publicId: "f2", key: "three", name: "Three", daysPerWeek: 3, weekdays: ["sun", "tue", "thu"], foodCategory: "healthy" },
    ],
    durations: [{ weeks: 1 }, { weeks: 4 }],
  } as unknown as ClientCatalogSnapshot;
  const cart = sel({ planKey: "fx", mealSizeId: "msz_fx", frequencyKey: "sun_wed", eatingDays: [], durationWeeks: 4, startDate: "2026-12-13", unitsPerDelivery: [3, 4] });

  it("asks for a split, then accepts one", () => {
    expect(nextBlockedReason(2, meals, { ...cart, unitsPerDelivery: undefined })).toBe("Choose meals for each delivery day.");
    expect(nextBlockedReason(2, meals, cart)).toBeNull();
  });

  it("refuses a delivery option of three days", () => {
    expect(nextBlockedReason(2, meals, { ...cart, frequencyKey: "three" })).toBe("Choose a delivery option.");
  });

  it("a full meal cart is not blocked on any step", () => {
    expect(firstBlockedStep(meals, cart)).toBeNull();
  });

  it("a trial asks for meals, not days", () => {
    expect(nextBlockedReason(3, meals, { ...cart, mealSizeId: "msz_trial", trialDays: undefined })).toBe("Choose how many trial meals to continue.");
  });
});

import { describe, expect, it } from "vitest";
import type { Catalog } from "../order-draft";
import type { Draft } from "../order-sections";
import { sectionSummaries } from "../split-layout";

const catalog = {
  plans: [{ key: "veg", name: "Veg" }, { key: "healthy", name: "Healthy" }],
  mealSizes: [{ id: "m1", name: "Standard", diet: "veg" }, { id: "m2", name: "Regular", diet: "healthy" }],
  frequencies: [],
  durations: [],
} as Catalog;

function stub(values: Record<string, unknown>, over: Record<string, unknown> = {}) {
  return {
    form: { watch: () => values },
    paymentMethods: [],
    paymentMethodId: null,
    couponCodes: [],
    coinPreview: null,
    discount: 0,
    quantity: false,
    isTrial: false,
    trialMeals: 1,
    deliveryDays: [],
    ...over,
  } as unknown as Draft;
}

const money = (n: number) => `$${n}`;

describe("sectionSummaries plan line", () => {
  it("keeps the Indian line", () => {
    const d = stub({ planKey: "veg", mealSizeId: "m1", persons: 1, eatingDays: ["mon", "tue", "wed", "thu", "fri"], durationWeeks: 4 });
    expect(sectionSummaries(d, catalog, [], money).plan).toBe("Veg · Standard · 1 person · Mon–Fri · 4 weeks");
  });

  it("names the weekly meals and split for a meal plan, with no persons or tiffins", () => {
    const d = stub(
      { planKey: "healthy", mealSizeId: "m2", persons: 1, eatingDays: ["mon", "tue"], unitsPerDelivery: [3, 4], durationWeeks: 4 },
      { quantity: true, deliveryDays: ["sun", "wed"] },
    );
    const plan = sectionSummaries(d, catalog, [], money).plan;
    expect(plan).toBe("Healthy · Regular · 7 meals a week (Wed 3 · Sun 4) · 4 weeks");
    expect(plan).not.toMatch(/person|tiffin/i);
  });

  it("shows the trial meal count for a meal trial", () => {
    const d = stub(
      { planKey: "healthy", mealSizeId: "m2", unitsPerDelivery: [3, 4], durationWeeks: 1 },
      { quantity: true, isTrial: true, trialMeals: 5, deliveryDays: ["sun", "wed"] },
    );
    const plan = sectionSummaries(d, catalog, [], money).plan;
    expect(plan).toContain("5 trial meals");
    expect(plan).not.toContain("a week");
  });
});

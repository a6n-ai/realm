import { describe, expect, it } from "vitest";
import { orderFormCatalog } from "../order-form-catalog";

type Catalog = Parameters<typeof orderFormCatalog>[0];
const row = (foodCategory: string, percent: number, over: Record<string, unknown> = {}) =>
  ({ kind: "duration", targetPublicId: null, percent, minWeeks: 1, minEatingDays: null, minTiffins: null, foodCategory, ...over });
const catalog = (discounts: unknown[]) => ({
  foodCategories: [{ key: "tiffin", template: "tiffin" }, { key: "healthy", template: "healthy" }],
  plans: [], mealSizes: [], frequencies: [], zones: [],
  durations: [{ publicId: "dur_4", weeks: 4 }, { publicId: "dur_8", weeks: 8 }],
  discounts, maxDiscountPct: 25,
}) as unknown as Catalog;

describe("orderFormCatalog durations", () => {
  it("keeps the Indian saving in savePct and adds one per food category", () => {
    const d = orderFormCatalog(catalog([row("tiffin", 5), row("healthy", 10)])).durations;
    expect(d.map((x) => x.savePct)).toEqual([5, 5]);
    expect(d[0]!.savePctByCategory).toEqual({ tiffin: 5, healthy: 10 });
  });
  it("a Health row is in savePctByCategory.healthy and nowhere else", () => {
    const d = orderFormCatalog(catalog([row("healthy", 10)])).durations;
    expect(d.every((x) => x.savePct === 0 && x.savePctByCategory.tiffin === 0)).toBe(true);
    expect(d.every((x) => x.savePctByCategory.healthy === 10)).toBe(true);
  });
  it("a meal tier is never a badge", () => {
    expect(orderFormCatalog(catalog([row("healthy", 10, { minTiffins: 20 })])).durations[0]!.savePctByCategory.healthy).toBe(0);
  });
});

describe("orderFormCatalog food categories", () => {
  it("sends each category's rules", () => {
    const out = orderFormCatalog(catalog([])).foodCategories!;
    expect(out.find((c) => c.key === "healthy")).toMatchObject({ key: "healthy", ordering: "quantity", unit: "meal", weekStartDay: "mon", limits: { min: 2, max: 14 } });
    expect(out.find((c) => c.key === "tiffin")).toMatchObject({ ordering: "days" });
  });
});

describe("orderFormCatalog Indian entries", () => {
  it("pins the Indian frequency and duration entries", () => {
    const c = {
      foodCategories: [{ key: "tiffin", template: "tiffin" }],
      plans: [], mealSizes: [], zones: [],
      frequencies: [{ publicId: "fq_1", key: "weekdays", name: "Weekdays", foodCategory: "tiffin", weekdays: ["mon", "tue"] }],
      durations: [{ publicId: "dur_4", weeks: 4 }],
      discounts: [row("tiffin", 5), { ...row("tiffin", 3), kind: "delivery", targetPublicId: "fq_1" }],
      maxDiscountPct: 25,
    } as unknown as Catalog;
    const out = orderFormCatalog(c);
    expect(out.frequencies[0]).toStrictEqual({ key: "weekdays", name: "Weekdays", foodCategory: "tiffin", mealStyle: undefined, weekdays: ["mon", "tue"], savePct: 3, tiered: false });
    expect(out.durations[0]).toStrictEqual({ weeks: 4, savePct: 5, savePctByCategory: { tiffin: 5 } });
  });
});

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

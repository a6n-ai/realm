import { describe, expect, it } from "vitest";
import { categoryRules } from "../category-rules";
import type { CatalogFoodCategory } from "../types";

const snap = (foodCategories?: CatalogFoodCategory[]) => ({ foodCategories, minTiffinsPerWeek: 3, maxTiffinsPerWeek: 7 });
const cat = (over: Partial<CatalogFoodCategory>): CatalogFoodCategory => ({
  key: "healthy", name: "Health", template: "healthy", ordering: "quantity", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null, ...over,
});

describe("categoryRules", () => {
  it("tiffin with no limits keeps the app-wide limits and the shared charge", () => {
    expect(categoryRules(snap([cat({ key: "tiffin", template: "tiffin", ordering: "days" })]), "tiffin")).toEqual({
      key: "tiffin", template: "tiffin", ordering: "days", unit: "tiffin", weekStartDay: "mon", limits: { min: 3, max: 7 }, baseDeliveryCharge: null,
    });
  });

  it("healthy with no limits takes the template's 2 and 14", () => {
    expect(categoryRules(snap([cat({})]), "healthy").limits).toEqual({ min: 2, max: 14 });
  });

  it("the category's own limits and charge win; 0 stays 0", () => {
    const r = categoryRules(snap([cat({ minUnitsPerWeek: 4, maxUnitsPerWeek: 10, baseDeliveryCharge: 0 })]), "healthy");
    expect(r.limits).toEqual({ min: 4, max: 10 });
    expect(r.baseDeliveryCharge).toBe(0);
  });

  it("a snapshot cached before categories carried rules reads as Indian", () => {
    expect(categoryRules(snap(undefined), "tiffin").ordering).toBe("days");
    expect(categoryRules(snap([]), "unknown").template).toBe("tiffin");
  });
});

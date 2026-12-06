import { describe, expect, it } from "vitest";
import { buildRows, discountStatus, type DiscountDto } from "./build-rows";

const now = 1_000;
const categories = [
  { key: "tiffin", name: "Indian", unit: "tiffin" as const, ordering: "days" as const, active: true },
  { key: "healthy", name: "Health", unit: "meal" as const, ordering: "quantity" as const, active: false },
];
const dto = (o: Partial<DiscountDto>): DiscountDto => ({
  publicId: "d1", name: "n", kind: "delivery", targetPublicId: null, percent: 10, amount: null, minWeeks: null, minEatingDays: null, foodCategory: "tiffin", minTiffins: null,
  startsAt: "", endsAt: "", active: true, startsAtMs: null, endsAtMs: null, ...o,
});

describe("discountStatus", () => {
  it("covers every state", () => {
    expect(discountStatus({ active: false }, now)).toBe("inactive");
    expect(discountStatus({ active: true, startsAtMs: 2_000 }, now)).toBe("scheduled");
    expect(discountStatus({ active: true, endsAtMs: 500 }, now)).toBe("expired");
    expect(discountStatus({ active: true, startsAtMs: 500, endsAtMs: 2_000 }, now)).toBe("active");
  });
});

describe("buildRows", () => {
  const rows = buildRows({
    currency: "CAD",
    discounts: [dto({}), dto({ publicId: "d2", kind: "duration", targetPublicId: "u1", percent: 5.5 }), dto({ publicId: "d3", targetPublicId: "f1" }),
      dto({ publicId: "d4", kind: "meal_size", targetPublicId: "m1", percent: 12 }), dto({ publicId: "d5", kind: "meal_size", targetPublicId: null, percent: 0, amount: 3 })],
    frequencies: [{ publicId: "f1", name: "3 Days/Wk" }],
    durations: [{ publicId: "u1", weeks: 8 }],
    mealSizes: [{ publicId: "m1", name: "Small" }],
    categories,
    coupons: [
      { publicId: "c1", code: "SAVE", kind: "percentage", valuePct: "15.00", valueAmount: null, active: true, startsAt: null, expiresAt: null },
      { publicId: "c2", code: "OFF5", kind: "fixed", valuePct: null, valueAmount: "5.00", active: true, startsAt: null, expiresAt: 10 },
    ],
    now,
  });
  it("labels, targets and values", () => {
    expect(rows.map((r) => [r.typeLabel, r.appliesTo, r.value])).toEqual([
      ["Delivery frequency", "All delivery frequencies", "10%"],
      ["Plan length", "8 weeks", "5.5%"],
      ["Delivery frequency", "3 Days/Wk", "10%"],
      ["Meal size", "Small", "12%"],
      ["Meal size", "All meal sizes", "$3 off"],
      ["Coupon", "SAVE", "15%"],
      ["Coupon", "OFF5", "$5 off"],
    ]);
  });
  it("redirect hrefs and statuses", () => {
    expect(rows[0].href).toBeNull();
    expect(rows[3].href).toBeNull();
    expect(rows[5].href).toBe("/dashboard/discounts/coupons");
    expect(rows[6].status).toBe("expired");
  });
  it("shows min eating days in the value", () => {
    const r = buildRows({ currency: "CAD", discounts: [dto({ minEatingDays: 4 })], frequencies: [], durations: [], mealSizes: [], categories, coupons: [], now });
    expect(r[0].value).toContain("4+ eating days");
  });
  it("shows the category and the meal tier", () => {
    const r = buildRows({ currency: "CAD", discounts: [dto({ kind: "duration", foodCategory: "healthy", minTiffins: 40, percent: 6 })], frequencies: [], durations: [], mealSizes: [], coupons: [], now, categories });
    expect(r[0]).toMatchObject({ category: "Health", value: expect.stringContaining("40+ meals") });
  });
  it("names an unknown category by its key and leaves coupons without one", () => {
    const r = buildRows({ currency: "CAD", discounts: [dto({ foodCategory: "jain" })], frequencies: [], durations: [], mealSizes: [], categories,
      coupons: [{ publicId: "c1", code: "A", kind: "fixed", valuePct: null, valueAmount: "5", active: true, startsAt: null, expiresAt: null }], now });
    expect(r.map((x) => x.category)).toEqual(["jain", ""]);
  });
});

import { expect, test } from "vitest";
import { priceOrder } from "../pricing";

const all = { label: "All periods", kind: "delivery" as const, targetId: null, pct: 500 };
const monthly = { label: "Monthly", kind: "delivery" as const, targetId: "dur_month", pct: 1000 };
const weekly = { label: "Weekly", kind: "delivery" as const, targetId: "dur_week", pct: 500 };
const flat = { label: "Large off", kind: "meal_size" as const, targetId: "msz_l", pct: 0, amount: 500 };
const large = { label: "Large", kind: "meal_size" as const, targetId: "msz_l", pct: 1000 };

test("the order's period picks its rule, and rules of one kind never stack", () => {
  expect(priceOrder(9000, 6, [all, monthly], { periodId: "dur_week" })).toMatchObject({ discount: 2700, total: 51300, discountLabel: "All periods" });
  expect(priceOrder(9000, 6, [all, monthly], { periodId: "dur_month" })).toMatchObject({ discount: 5400, total: 48600, discountLabel: "Monthly" });
});

test("the discount rounds to the nearest fils", () => {
  expect(priceOrder(7933, 3, [{ ...all, pct: 1250 }], { periodId: "dur_1" })).toMatchObject({ gross: 23799, discount: 2975, total: 20824 });
});

test("one rule of each kind adds up, and only for the chosen period and meal size", () => {
  const ctx = { periodId: "dur_week", mealSizeId: "msz_l" };
  // 9000 x 26 = 234000. 5% = 11700, plus 5.00 a day = 13000.
  expect(priceOrder(9000, 26, [weekly, flat], ctx)).toMatchObject({ discountPct: 1056, discount: 24700, total: 209300, discountLabel: "Weekly + Large off" });
  expect(priceOrder(9000, 26, [weekly, flat], { ...ctx, periodId: "dur_other" })).toMatchObject({ discount: 13000, discountLabel: "Large off" });
});

test("the cap limits the total", () => {
  expect(priceOrder(9000, 26, [weekly, large], { periodId: "dur_week", mealSizeId: "msz_l", maxPct: 1200 })).toMatchObject({ discountPct: 1200, discount: 28080, total: 205920 });
});

test("money off never exceeds the price", () => {
  expect(priceOrder(300, 2, [flat], { mealSizeId: "msz_l" })).toMatchObject({ discount: 600, total: 0 });
});

test("a half fils rounds up, with no float drift", () => {
  expect(priceOrder(970, 2, [{ ...all, pct: 1250 }], { periodId: "dur_1" })).toMatchObject({ discount: 243 });
});

test("an order period discount needs a period on the order", () => {
  expect(priceOrder(9000, 6, [all])).toMatchObject({ discount: 0 });
  expect(priceOrder(9000, 6, [all], { periodId: "dur_1" })).toMatchObject({ discount: 2700 });
});

test("of one type only the bigger applies: every target or this one", () => {
  const every = { label: "Every", kind: "meal_size" as const, targetId: null, pct: 500 };
  expect(priceOrder(9000, 6, [every, large], { mealSizeId: "msz_l" })).toMatchObject({ discount: 5400, discountLabel: "Large" });
  // 5% of 54000 is 2700; AED 5 a day is 3000.
  expect(priceOrder(9000, 6, [every, flat], { mealSizeId: "msz_l" })).toMatchObject({ discount: 3000, discountLabel: "Large off" });
  const every8 = { ...all, pct: 800 };
  expect(priceOrder(9000, 6, [every8, weekly], { periodId: "dur_week" })).toMatchObject({ discount: 4320, discountLabel: "All periods" });
});

test("a rule targeting another period does not apply", () => {
  expect(priceOrder(9000, 6, [weekly], { periodId: "dur_month" })).toMatchObject({ discount: 0, total: 54000, discountLabel: null });
  // A rule left over from delivery frequencies matches no period.
  expect(priceOrder(9000, 6, [{ ...weekly, targetId: "frq_mwf" }], { periodId: "dur_week" })).toMatchObject({ discount: 0 });
});

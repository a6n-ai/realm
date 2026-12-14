import { expect, test } from "vitest";
import { priceOrder } from "../pricing";

const rules = [
  { label: "Two weeks", minDays: 12, pct: 500 },
  { label: "Month", minDays: 26, pct: 1000 },
];

test("the best rule the length reaches applies, and rules never stack", () => {
  expect(priceOrder(9000, 6, rules)).toMatchObject({ discount: 0, total: 54000, discountLabel: null });
  expect(priceOrder(9000, 12, rules)).toMatchObject({ discountPct: 500, discount: 5400, total: 102600 });
  expect(priceOrder(9000, 26, rules)).toMatchObject({ discountPct: 1000, discount: 23400, total: 210600, discountLabel: "Month" });
});

test("the discount rounds to the nearest fils", () => {
  expect(priceOrder(7933, 3, [{ label: "x", minDays: 3, pct: 1250 }])).toMatchObject({ gross: 23799, discount: 2975, total: 20824 });
});

const length = { label: "Month", minDays: 26, pct: 1000 };
const weekly = { label: "Weekly", kind: "delivery" as const, targetId: "dur_week", minDays: 0, pct: 500 };
const flat = { label: "Large off", kind: "meal_size" as const, targetId: "msz_l", minDays: 0, pct: 0, amount: 500 };

test("one rule of each kind adds up, and only for the chosen period and meal size", () => {
  const ctx = { periodId: "dur_week", mealSizeId: "msz_l" };
  // 9000 x 26 = 234000. 15% = 35100, plus 5.00 a day = 13000.
  expect(priceOrder(9000, 26, [length, weekly, flat], ctx)).toMatchObject({ discountPct: 2056, discount: 48100, total: 185900, discountLabel: "Month + Weekly + Large off" });
  expect(priceOrder(9000, 26, [length, weekly, flat], { periodId: "dur_other" })).toMatchObject({ discount: 23400, discountLabel: "Month" });
});

test("the cap limits the total", () => {
  expect(priceOrder(9000, 26, [length, weekly], { periodId: "dur_week", maxPct: 1200 })).toMatchObject({ discountPct: 1200, discount: 28080, total: 205920 });
});

test("money off never exceeds the price", () => {
  expect(priceOrder(300, 2, [flat], { mealSizeId: "msz_l" })).toMatchObject({ discount: 600, total: 0 });
});

test("a half fils rounds up, with no float drift", () => {
  expect(priceOrder(970, 2, [{ label: "x", minDays: 2, pct: 1250 }])).toMatchObject({ discount: 243 });
});

test("an order period discount needs a period on the order", () => {
  const every = { label: "Every", kind: "delivery" as const, targetId: null, minDays: 0, pct: 500 };
  expect(priceOrder(9000, 6, [every])).toMatchObject({ discount: 0 });
  expect(priceOrder(9000, 6, [every], { periodId: "dur_1" })).toMatchObject({ discount: 2700 });
});

test("the longest tier reached wins, even when a shorter one gives more", () => {
  const tiers = [{ label: "Month", minDays: 26, pct: 1000 }, { label: "Two months", minDays: 52, pct: 800 }];
  expect(priceOrder(9000, 52, tiers)).toMatchObject({ discountPct: 800, discountLabel: "Two months" });
});

test("of one type only the bigger applies: every target or this one", () => {
  const every = { label: "Every", kind: "meal_size" as const, targetId: null, minDays: 0, pct: 500 };
  const large = { label: "Large", kind: "meal_size" as const, targetId: "msz_l", minDays: 0, pct: 1000 };
  expect(priceOrder(9000, 6, [every, large], { mealSizeId: "msz_l" })).toMatchObject({ discount: 5400, discountLabel: "Large" });
  // 5% of 54000 is 2700; AED 5 a day is 3000.
  expect(priceOrder(9000, 6, [every, flat], { mealSizeId: "msz_l" })).toMatchObject({ discount: 3000, discountLabel: "Large off" });
  const all = { label: "All", kind: "delivery" as const, targetId: null, minDays: 0, pct: 800 };
  expect(priceOrder(9000, 6, [all, weekly], { periodId: "dur_week" })).toMatchObject({ discount: 4320, discountLabel: "All" });
});

test("a rule targeting another period does not apply", () => {
  expect(priceOrder(9000, 6, [weekly], { periodId: "dur_month" })).toMatchObject({ discount: 0, total: 54000, discountLabel: null });
  // A rule left over from delivery frequencies matches no period.
  expect(priceOrder(9000, 6, [{ ...weekly, targetId: "frq_mwf" }], { periodId: "dur_week" })).toMatchObject({ discount: 0 });
});

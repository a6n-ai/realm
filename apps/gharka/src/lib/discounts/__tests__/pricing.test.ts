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

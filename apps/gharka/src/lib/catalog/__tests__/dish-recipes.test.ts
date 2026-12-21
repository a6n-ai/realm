import { expect, test } from "vitest";
import { recipeSummary } from "../dish-recipes";

const r = (kcal: number, lines: number) => ({ kcal, lines });

test("calories span the offered plans that have a recipe", () => {
  expect(recipeSummary(["balanced", "veg"], { balanced: r(806, 5), veg: r(432, 4) })).toEqual({ kcalRange: [432, 806], missing: [], short: [] });
});

test("one value stays one value, and a plan the dish is not offered to is ignored", () => {
  expect(recipeSummary(["balanced"], { balanced: r(500, 3), other: r(100, 9) }).kcalRange).toEqual([500, 500]);
});

test("a plan without a recipe is missing and left out of the range", () => {
  expect(recipeSummary(["balanced", "veg"], { balanced: r(500, 4) })).toEqual({ kcalRange: [500, 500], missing: ["veg"], short: [] });
});

test("fewer than 3 lines is short, 3 is ready", () => {
  expect(recipeSummary(["a", "b"], { a: r(300, 2), b: r(400, 3) })).toEqual({ kcalRange: [300, 400], missing: [], short: ["a"] });
});

test("no recipe on any plan, or no plan at all, has no range", () => {
  expect(recipeSummary(["a"], {})).toEqual({ kcalRange: null, missing: ["a"], short: [] });
  expect(recipeSummary([], { a: r(300, 5) })).toEqual({ kcalRange: null, missing: [], short: [] });
});

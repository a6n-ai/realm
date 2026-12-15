import { describe, expect, it } from "vitest";
import { calorieRange, costPer100gServed, kcalOutsideTarget, kcalRangeText, portionGrams, servingsOf, totals } from "./nutrition";

// Values from the workbook's Ingredients and Recipe Lines sheets.
const chicken = { kcal: 1800, protein: 260, carbs: 20, fat: 75, fibre: 2, buyPerKg: 1700, yield: 720 };

describe("kitchen nutrition", () => {
  it("costs chicken curry-cut at AED 2.36 per 100 g served, as the workbook does", () => {
    expect(costPer100gServed(chicken)).toBeCloseTo(2.3611, 4);
  });

  it("works out grams as Medium grams x GU x servings per GU", () => {
    expect(servingsOf(200, 50)).toBe(1); // Medium lunch: 2 GU of half a serving
    expect(servingsOf(230, 50)).toBeCloseTo(1.15); // Large lunch
    expect(servingsOf(85, 100)).toBeCloseTo(0.85); // Small snack
    expect(portionGrams(100, 230, 50)).toBeCloseTo(115);
  });

  it("scales macros and cost from Medium grams by the servings", () => {
    const line = { gramsM: 1000, ingredient: chicken };
    expect(totals([line])).toMatchObject({ kcal: 180, protein: 26, fat: 7.5 });
    expect(totals([line], 0.85).kcal).toBeCloseTo(153);
    expect(totals([line, line], 1.15).costAed).toBeCloseTo(2 * 1.15 * 2.3611, 3);
  });

  it("ranges a meal's calories from the lightest and heaviest dish of each item", () => {
    expect(calorieRange([{ servings: 1, kcal: [91, 120] }, { servings: 0.5, kcal: [300, 200] }, { servings: 1, kcal: [] }])).toEqual([191, 270]);
  });

  it("words a calorie range, one number when both ends match", () => {
    expect(kcalRangeText([1726, 1829])).toBe("1,726 to 1,829 kcal");
    expect(kcalRangeText([91, 91])).toBe("91 kcal");
  });

  it("flags a range that leaves the plan target by more than 10%", () => {
    expect(kcalOutsideTarget([1530, 1870], 1700)).toBe(false);
    expect(kcalOutsideTarget([1529, 1700], 1700)).toBe(true);
    expect(kcalOutsideTarget([1700, 1871], 1700)).toBe(true);
    expect(kcalOutsideTarget([0, 0], 1700)).toBe(false); // no recipes: nothing to compare
    expect(kcalOutsideTarget([100, 200], null)).toBe(false);
  });
});

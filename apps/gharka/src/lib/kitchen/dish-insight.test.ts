import { describe, expect, it } from "vitest";
import { lineShares, macroSplit, median, planWarnings } from "./dish-insight";

const base = { planName: "Balanced", mealLabel: "Lunch", offered: true, kcal: 400, peerMedian: 400 as number | null, lines: [{ ingredient: "Rice", base: 100 }, { ingredient: "Dal", base: 80 }, { ingredient: "Ghee", base: 5 }] };

describe("dish insight", () => {
  it("takes the median of an odd or even list, null when empty", () => {
    expect(median([300, 100, 200])).toBe(200);
    expect(median([100, 200, 300, 400])).toBe(250);
    expect(median([])).toBeNull();
  });

  it("shares each line's calories of the dish total, in whole percent summing to 100", () => {
    expect(lineShares([50, 30, 20])).toEqual([50, 30, 20]);
    expect(lineShares([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(lineShares([0, 0])).toEqual([0, 0]);
    expect(lineShares([])).toEqual([]);
  });

  it("splits macro calories 4/4/9 into protein, carbs and fat percent", () => {
    expect(macroSplit({ protein: 25, carbs: 50, fat: 11.111 })).toEqual({ protein: 25, carbs: 50, fat: 25 });
    expect(macroSplit({ protein: 0, carbs: 0, fat: 0 })).toEqual({ protein: 0, carbs: 0, fat: 0 });
  });

  it("warns nothing for a sound recipe near its peers", () => {
    expect(planWarnings(base)).toEqual([]);
  });

  it("says when an offered plan has no recipe, and stays quiet for a plan the dish is not on", () => {
    expect(planWarnings({ ...base, lines: [], kcal: 0 })).toEqual([{ kind: "no_recipe", text: "No recipe for Balanced yet." }]);
    expect(planWarnings({ ...base, lines: [], kcal: 0, offered: false })).toEqual([]);
  });

  it("flags a recipe of fewer than 3 ingredients", () => {
    expect(planWarnings({ ...base, lines: base.lines.slice(0, 2) })).toEqual([{ kind: "few_lines", text: "Only 2 ingredients in the Balanced recipe." }]);
    expect(planWarnings({ ...base, lines: base.lines.slice(0, 1) })[0].text).toBe("Only 1 ingredient in the Balanced recipe.");
  });

  it("flags an ingredient with 0 grams", () => {
    expect(planWarnings({ ...base, lines: [...base.lines.slice(0, 2), { ingredient: "Ghee", base: 0 }] })).toEqual([{ kind: "zero_grams", text: "Ghee has 0 g in the Balanced recipe." }]);
  });

  it("flags calories more than 25% from the peer median, either way, and not at exactly 25%", () => {
    expect(planWarnings({ ...base, kcal: 500 })).toEqual([]);
    expect(planWarnings({ ...base, kcal: 300 })).toEqual([]);
    expect(planWarnings({ ...base, kcal: 520 })[0]).toMatchObject({ kind: "outlier", text: "Calories are 30% above the usual 400 kcal for Lunch dishes on Balanced." });
    expect(planWarnings({ ...base, kcal: 200 })[0].text).toBe("Calories are 50% below the usual 400 kcal for Lunch dishes on Balanced.");
  });

  it("skips the outlier check when there are no peers", () => {
    expect(planWarnings({ ...base, kcal: 900, peerMedian: null })).toEqual([]);
  });
});

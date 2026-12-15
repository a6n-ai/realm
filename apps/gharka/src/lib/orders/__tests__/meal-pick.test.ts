import { describe, expect, it } from "vitest";
import { DEFAULT_PICK_RULE, isValidPick, pickHint, pickKey, pickLabel, pickPrice, saleHint, validPicks, type MealTime, type PickItem } from "../meal-pick";

const A = ["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"];
const times: MealTime[] = A.map((key) => ({ key, label: key, icon: null, main: key === "lunch" || key === "dinner" }));
const items: PickItem[] = A.map((time) => ({ time, tuAmount: time === "mid_morning" || time === "evening_snack" ? 100 : 200, multiplier: 100 }));

describe("meal pick", () => {
  it("prices a pick by its share of the food", () => {
    expect(pickPrice(9000, 2000, items, A)).toBe(9000);
    expect(pickPrice(9000, 2000, items, ["breakfast", "lunch", "dinner"])).toBe(7300);
    expect(pickPrice(9000, 2000, items, ["lunch", "dinner"])).toBe(5500);
    expect(pickPrice(9000, 2000, items.map((i) => (i.time === "lunch" ? { ...i, multiplier: 120 } : i)), A)).toBe(9400);
    expect(pickPrice(1500, 2000, items, ["lunch", "dinner"])).toBe(1500);
    expect(pickPrice(1550, 2000, items, ["lunch", "dinner"])).toBe(1550);
  });

  it("names the rule and the main times in the hint", () => {
    const labelled = (...main: string[]) => ["Breakfast", "Lunch", "Dinner"].map((label) => ({ key: label, label, icon: null, main: main.includes(label) }));
    expect(pickHint(labelled("Lunch", "Dinner"), DEFAULT_PICK_RULE)).toBe("Pick at least 2 meals, with at least 1 main meal (lunch or dinner)");
    expect(pickHint(labelled("Lunch"), DEFAULT_PICK_RULE)).toBe("Pick at least 2 meals, with at least 1 main meal (lunch)");
    expect(pickHint(labelled("Breakfast", "Lunch", "Dinner"), { minMeals: 3, minMain: 2 })).toBe("Pick at least 3 meals, with at least 2 main meals (breakfast, lunch or dinner)");
    expect(pickHint(labelled("Lunch", "Dinner"), { minMeals: 2, minMain: 2 })).toBe("Pick at least 2 meals, with at least 2 main meals (lunch and dinner)");
    expect(pickHint(labelled("Lunch", "Dinner"), { minMeals: 2, minMain: 0 })).toBe("Pick at least 2 meals");
    expect(pickHint(labelled("Lunch", "Dinner"), { minMeals: 1, minMain: 1 })).toBe("Pick at least 1 meal, with at least 1 main meal (lunch or dinner)");
    expect(saleHint(labelled("Lunch", "Dinner"), { minMeals: 3, minMain: 1 })).toBe("A size on sale needs at least 3 meals, with at least 1 main meal (lunch or dinner)");
  });

  it("has defaults of 2 meals and 1 main meal", () => {
    expect(DEFAULT_PICK_RULE).toEqual({ minMeals: 2, minMain: 1 });
    expect(isValidPick(times, ["dinner", "breakfast"])).toBe(true);
    expect(isValidPick(times, ["lunch"])).toBe(false);
  });

  it("needs distinct known times, at least minMeals of them and minMain main ones", () => {
    const rule = (minMeals: number, minMain: number) => ({ minMeals, minMain });
    expect(isValidPick(times, ["lunch"], rule(1, 1))).toBe(true);
    expect(isValidPick(times, ["breakfast"], rule(1, 1))).toBe(false);
    expect(isValidPick(times, ["breakfast"], rule(1, 0))).toBe(true);
    expect(isValidPick(times, ["lunch", "lunch"], rule(1, 1))).toBe(false);
    expect(isValidPick(times, ["lunch", "brunch"], rule(1, 1))).toBe(false);
    expect(isValidPick(times, ["lunch"], rule(2, 1))).toBe(false);
    expect(isValidPick(times, ["breakfast", "mid_morning"], rule(2, 1))).toBe(false);
    expect(isValidPick(times, ["lunch", "dinner"], rule(2, 1))).toBe(true);
    expect(isValidPick(times, ["breakfast", "lunch"], rule(3, 2))).toBe(false);
    expect(isValidPick(times, ["breakfast", "lunch", "mid_morning"], rule(3, 2))).toBe(false);
    expect(isValidPick(times, ["breakfast", "lunch", "dinner"], rule(3, 2))).toBe(true);
    expect(isValidPick(times, ["lunch", "dinner"], rule(3, 2))).toBe(false);
  });

  it("lists the valid picks of each rule", () => {
    expect(validPicks(times, { minMeals: 1, minMain: 1 })).toHaveLength(24); // 31 non-empty sets, less 7 with neither lunch nor dinner
    expect(validPicks(times, DEFAULT_PICK_RULE)).toHaveLength(22);
    expect(validPicks(times, { minMeals: 3, minMain: 2 })).toHaveLength(7); // lunch + dinner and any 1..3 of the other 3
    expect(validPicks(times, { minMeals: 5, minMain: 2 })).toEqual(["breakfast,mid_morning,lunch,evening_snack,dinner"]);
    expect(validPicks(times, { minMeals: 6, minMain: 1 })).toEqual([]);
    expect(validPicks(times, { minMeals: 2, minMain: 3 })).toEqual([]);
  });

  it("keys and labels picks in times order", () => {
    expect(pickKey(times, ["dinner", "breakfast"])).toBe("breakfast,dinner");
    expect(validPicks(times, DEFAULT_PICK_RULE)).toContain("breakfast,dinner");
    expect(pickLabel(new Map([["breakfast", "Breakfast"]]), "breakfast,brunch")).toBe("Breakfast, brunch");
  });
});

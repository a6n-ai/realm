import { describe, expect, it } from "vitest";
import { DEFAULT_PICK_RULE, isValidPick, pickHint, pickKey, pickLabel, pickPrice, saleHint, validPicks, type MealTime, type PickItem } from "../meal-pick";

const A = ["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"];
const times: MealTime[] = A.map((key) => ({ key, label: key, icon: null }));
const items: PickItem[] = A.map((time) => ({ time, tuAmount: time === "mid_morning" || time === "evening_snack" ? 100 : 200 }));

describe("meal pick", () => {
  it("prices a pick by its share of the food", () => {
    expect(pickPrice(9000, items, A)).toBe(9000);
    expect(pickPrice(9000, items, ["breakfast", "lunch", "dinner"])).toBe(6800); // 75% = 67.50, to the dirham
    expect(pickPrice(9000, items, ["lunch", "dinner"])).toBe(4500);
    expect(pickPrice(9000, items, ["lunch"])).toBe(2300); // 25% = 22.50
    expect(pickPrice(1550, items, ["lunch", "dinner"])).toBe(800);
  });

  it("names the minimum in the hints", () => {
    expect(pickHint(DEFAULT_PICK_RULE)).toBe("Pick at least 2 meals");
    expect(pickHint({ minMeals: 1 })).toBe("Pick at least 1 meal");
    expect(saleHint({ minMeals: 3 })).toBe("A size on sale needs at least 3 meals with a dish and a delivery time");
  });

  it("needs distinct known times, at least minMeals of them, whichever they are", () => {
    expect(isValidPick(times, ["breakfast"], { minMeals: 1 })).toBe(true);
    expect(isValidPick(times, ["breakfast", "evening_snack"])).toBe(true);
    expect(isValidPick(times, ["lunch"])).toBe(false);
    expect(isValidPick(times, ["lunch", "lunch"], { minMeals: 1 })).toBe(false);
    expect(isValidPick(times, ["lunch", "brunch"], { minMeals: 1 })).toBe(false);
  });

  it("lists the valid picks of each rule", () => {
    expect(validPicks(times, { minMeals: 1 })).toHaveLength(31);
    expect(validPicks(times, DEFAULT_PICK_RULE)).toHaveLength(26);
    expect(validPicks(times, { minMeals: 5 })).toEqual(["breakfast,mid_morning,lunch,evening_snack,dinner"]);
    expect(validPicks(times, { minMeals: 6 })).toEqual([]);
  });

  it("keys and labels picks in times order", () => {
    expect(pickKey(times, ["dinner", "breakfast"])).toBe("breakfast,dinner");
    expect(validPicks(times, DEFAULT_PICK_RULE)).toContain("breakfast,dinner");
    expect(pickLabel(new Map([["breakfast", "Breakfast"]]), "breakfast,brunch")).toBe("Breakfast, brunch");
  });
});

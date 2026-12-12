import { describe, expect, it } from "vitest";
import { isValidPick, pickHint, pickKey, pickLabel, pickPrice, validPicks, type MealTime, type PickItem } from "../meal-pick";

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

  it("names the main times in the hint", () => {
    const labelled = (...main: string[]) => ["Breakfast", "Lunch", "Dinner"].map((label) => ({ key: label, label, icon: null, main: main.includes(label) }));
    expect(pickHint(labelled("Lunch", "Dinner"))).toBe("Pick at least 2 meals, with lunch or dinner");
    expect(pickHint(labelled("Lunch"))).toBe("Pick at least 2 meals, with lunch");
    expect(pickHint(labelled("Breakfast", "Lunch", "Dinner"))).toBe("Pick at least 2 meals, with breakfast, lunch or dinner");
  });

  it("needs two distinct known times and a main one", () => {
    expect(isValidPick(times, ["lunch"])).toBe(false);
    expect(isValidPick(times, ["breakfast", "mid_morning"])).toBe(false);
    expect(isValidPick(times, ["lunch", "lunch"])).toBe(false);
    expect(isValidPick(times, ["lunch", "lunch", "dinner"])).toBe(false);
    expect(isValidPick(times, ["lunch", "brunch"])).toBe(false);
    expect(isValidPick(times, ["lunch", "dinner", "brunch"])).toBe(false);
    expect(isValidPick(times, ["dinner", "breakfast"])).toBe(true);
  });

  it("keys and labels picks in times order", () => {
    expect(pickKey(times, ["dinner", "breakfast"])).toBe("breakfast,dinner");
    expect(validPicks(times)).toHaveLength(22); // 26 sets of 2+, less 4 with neither lunch nor dinner
    expect(validPicks(times)).toContain("breakfast,dinner");
    expect(pickLabel(new Map([["breakfast", "Breakfast"]]), "breakfast,brunch")).toBe("Breakfast, brunch");
  });
});

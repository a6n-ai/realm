import { describe, expect, it } from "vitest";
import { cellDate, kitchenSql, offeredTo, planKey, type Sheets } from "./kitchen-sql";

// A two-dish slice of the workbook, with the same title rows and header rows.
const sheets: Sheets = {
  "READ ME": [["VEGETARIAN", "Pure lacto-vegetarian."]],
  "Costing & Pricing": [
    ["Tier factor – S", 0.85],
    ["Menu cycle start date", new Date("2026-09-01T00:00:00Z")],
    ["Plan", "Tier", "Avg raw food cost/day", "+ waste", "Packaging", "Landed", "Recommended price/day"],
    ["VEGETARIAN", "M", 17, 1, 4.5, 23, 77],
  ],
  "Daily Check": [["Daily Nutrition Guardrail"], ["Plan", "Tier", "Target kcal", "Target protein"], ["VEGETARIAN", "M", 2000, 100, 1]],
  Ingredients: [["Ingredient Master"], ["Key", "Ingredient", "Group", "Veg"], ["idli", "Idli", "carb", "Veg", 140, 4.5, 28, 0.6, 1, 6, 1, 0.6, "soft idli"]],
  "14-Day Calendar": [["Day", "Meal", "Opt", "Dish", "Veg", "Region", "Offered to"], ["DAY 1"], [1, "Breakfast", "V1", "Idli", "VEG", "South Indian", "Vegetarian only"]],
  "Master Meal Sheet": [["Dish ID", "Day", "Meal", "Opt", "Dish name", "Veg", "Region", "Description"], ["D01-BF-V1", 1, "Breakfast", "V1", "Idli's Plate", "VEG", "South Indian", "Three idlis"]],
  "Recipe Lines": [["Dish ID", "Day", "Slot", "Opt", "Dish", "Veg", "Plan", "Role", "Ing key", "Ingredient", "Grams S", "Grams M", "Grams L"], ["D01-BF-V1", 1, "BF", "V1", "Idli", "VEG", "VEGETARIAN", "C", "idli", "Idli", 55, 65, 75.5]],
};

describe("kitchenSql", () => {
  const { statements, counts } = kitchenSql(sheets, "org_1", 1000);
  const all = statements.join("\n");

  it("counts what it imports", () => {
    expect(counts).toEqual({ plans: 1, ingredients: 1, dishes: 1, recipeLines: 1 });
  });

  it("stores fixed-unit integers: x10 macros and grams, fils, yield x1000", () => {
    expect(all).toContain("'idli', 'Idli', 'carb', 1, 1400, 45, 280, 6, 10,\n        600, 1000");
    expect(all).toContain("550, 650, 755");
    expect(all).toContain("0, 2000, 0, NULL, 100, NULL"); // only M is in this slice
    expect(all).toContain("7700"); // AED 77 a day
  });

  it("escapes quotes and takes the slot from the dish code", () => {
    expect(all).toContain("'Idli''s Plate'");
    expect(all).toContain("'D01-BF-V1', 1, 'BF', 'V1'");
  });

  it("keeps the cycle start as a date and upserts instead of replacing", () => {
    expect(all).toContain('"cycleStart":"2026-09-01"');
    expect(all).toContain("ON CONFLICT(organization_id, code) DO UPDATE");
  });

  it("reads who a dish is offered to from the calendar", () => {
    expect(all).toContain(`'["vegetarian"]'`);
    const plans = ["balanced", "vegetarian", "weight-loss", "muscle-gain"];
    expect(offeredTo("All four plans", plans)).toEqual(plans);
    expect(offeredTo("Balanced · Weight Loss · Muscle Gain", plans)).toEqual(["balanced", "weight-loss", "muscle-gain"]);
    expect(() => offeredTo("Keto only", plans)).toThrow();
  });

  it("uses the public site's plan keys", () => {
    expect(planKey("WEIGHT LOSS")).toBe("weight-loss");
  });
});

it("keeps a sheet date as the calendar day it shows", () => {
  expect(cellDate(new Date(2026, 8, 1))).toBe("2026-09-01");
});

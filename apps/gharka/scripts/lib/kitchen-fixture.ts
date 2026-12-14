// A two-dish slice of the workbook, with the same title rows and header rows.
import type { Sheets } from "./kitchen-sql";

export const sheets: Sheets = {
  "READ ME": [["VEGETARIAN", "Pure lacto-vegetarian."]],
  "Costing & Pricing": [
    ["Tier factor – S", 0.85],
    ["Tier factor – M", 1],
    ["Tier factor – L", 1.15],
    ["Packaging cost / day", 4.5],
    ["Delivery cost / day", 7],
    ["Direct kitchen labour / day", 6.5],
    ["Menu cycle start date", new Date("2026-09-01T00:00:00Z")],
    ["Plan", "Tier", "Avg raw food cost/day", "+ waste", "Packaging", "Landed", "Recommended price/day"],
    ["BALANCED", "S", 17, 1, 4.5, 23, 80],
    ["BALANCED", "M", 17, 1, 4.5, 23, 90],
    ["BALANCED", "L", 17, 1, 4.5, 23, 100],
    ["VEGETARIAN", "S", 17, 1, 4.5, 23, 67],
    ["VEGETARIAN", "M", 17, 1, 4.5, 23, 77],
    ["VEGETARIAN", "L", 17, 1, 4.5, 23, 87],
  ],
  "Daily Check": [
    ["Daily Nutrition Guardrail"],
    ["Plan", "Tier", "Target kcal", "Target protein"],
    ["BALANCED", "M", 2000, 100, 1],
    ["VEGETARIAN", "M", 2000, 100, 1],
    ["BALANCED", "S", 1700, 85],
    ["BALANCED", "L", 2300, 115],
    ["VEGETARIAN", "S", 1700, 85],
    ["VEGETARIAN", "L", 2300, 115],
  ],
  Ingredients: [
    ["Ingredient Master"],
    ["Key", "Ingredient", "Group", "Veg"],
    ["idli", "Idli", "carb", "Veg", 140, 4.5, 28, 0.6, 1, 6, 1, 0.6, "soft idli"],
    ["chicken", "Chicken", "protein", "Non-veg", 165, 31, 0, 3.6, 0, 20, 0.75, 0.6, "chicken"],
  ],
  "14-Day Calendar": [
    ["Day", "Meal", "Opt", "Dish", "Veg", "Region", "Offered to"],
    ["DAY 1"],
    [1, "Breakfast", "V1", "Idli", "VEG", "South Indian", "All four plans"],
    [1, "Lunch", "N1", "Chicken", "NON-VEG", "North Indian", "Balanced only"],
  ],
  "Master Meal Sheet": [
    ["Dish ID", "Day", "Meal", "Opt", "Dish name", "Veg", "Region", "Description"],
    ["D01-BF-V1", 1, "Breakfast", "V1", "Idli's Plate", "VEG", "South Indian", "Three idlis"],
    ["D01-LN-N1", 1, "Lunch", "N1", "Chicken Curry", "NON-VEG", "North Indian", "Home style"],
  ],
  "Recipe Lines": [
    ["Dish ID", "Day", "Slot", "Opt", "Dish", "Veg", "Plan", "Role", "Ing key", "Ingredient", "Grams S", "Grams M", "Grams L"],
    ["D01-BF-V1", 1, "BF", "V1", "Idli", "VEG", "BALANCED", "C", "idli", "Idli", 55, 65, 75.5],
    ["D01-BF-V1", 1, "BF", "V1", "Idli", "VEG", "VEGETARIAN", "C", "idli", "Idli", 55, 65, 75.5],
    ["D01-LN-N1", 1, "LN", "N1", "Chicken", "NON-VEG", "BALANCED", "P", "chicken", "Chicken", 85, 100, 115],
  ],
};

import { expect, test } from "vitest";
import { matchesDish, nutritionText } from "../dish-search";

const dal = {
  name: "Dal Tadka",
  ingredients: ["toor dal", "ghee", "low-fat paneer"],
  planIngredients: { balanced: ["toor dal", "ghee"], "muscle-gain": ["toor dal", "low-fat paneer"] },
  planKeys: ["balanced", "muscle-gain"],
  veg: true,
  category: "lunch",
  nutrition: { balanced: [400, 20], "muscle-gain": [500, 35] } as Record<string, [number, number]>,
};

test("every word must be in the name or an ingredient, in any order", () => {
  expect(matchesDish(dal, { q: "paneer  dal" })).toBe(true);
  expect(matchesDish(dal, { q: "dal chicken" })).toBe(false);
  expect(matchesDish(dal, { q: " " })).toBe(true);
});

test("the plan, meal and veg filters narrow the search, using that plan's ingredients", () => {
  expect(matchesDish(dal, { q: "paneer", plan: "balanced" })).toBe(false);
  expect(matchesDish(dal, { q: "paneer", plan: "muscle-gain" })).toBe(true);
  expect(matchesDish(dal, { plan: "vegetarian" })).toBe(false);
  expect(matchesDish(dal, { meal: "dinner" })).toBe(false);
  expect(matchesDish({ ...dal, veg: false }, { veg: true })).toBe(false);
});

test("nutrition is one plan's figures or the spread", () => {
  expect(nutritionText(dal, "balanced")).toBe("400 kcal, 20 g protein");
  expect(nutritionText(dal)).toBe("400 to 500 kcal");
  expect(nutritionText({ nutrition: {} })).toBe("");
});

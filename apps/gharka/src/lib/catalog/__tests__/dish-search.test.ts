import { expect, test } from "vitest";
import { browseDishes, matchesDish, nutritionText, sectionText } from "../dish-search";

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

const many = (category: string, n: number) => Array.from({ length: n }, (_, i) => ({ ...dal, name: `${category} ${i}`, category, categoryLabel: category, region: "North Indian", veg: i > 0 }));
const menu = [...many("breakfast", 30), ...many("lunch", 10)];

test("with no search or meal it shows eight of every meal", () => {
  const { overview, total, pages, sections } = browseDishes(menu, {});
  expect([overview, total, pages]).toEqual([true, 40, 1]);
  expect(sections.map((s) => [s.key, s.total, s.dishes.length])).toEqual([["breakfast", 30, 8], ["lunch", 10, 8]]);
});

test("a search is cut into pages, and a page can span two meals", () => {
  const second = browseDishes(menu, { q: "dal", page: 2 });
  expect([second.total, second.page, second.pages]).toEqual([40, 2, 2]);
  expect(second.sections.map((s) => [s.key, s.total, s.dishes.length])).toEqual([["breakfast", 30, 6], ["lunch", 10, 10]]);
  expect(second.sections[0].dishes[0].name).toBe("breakfast 24");
  // A page past the end is the last one, and a meal with nothing on the page is left out.
  expect(browseDishes(menu, { q: "dal", page: 9 }).page).toBe(2);
  expect(browseDishes(menu, { q: "dal" }).sections.map((s) => s.key)).toEqual(["breakfast"]);
});

test("a section says how many, how many are vegetarian, from where and the calories", () => {
  expect(sectionText(browseDishes(menu, { meal: "lunch" }).sections[0])).toBe("10 dishes, 9 vegetarian. 10 North Indian. 400 to 500 kcal a serving.");
});

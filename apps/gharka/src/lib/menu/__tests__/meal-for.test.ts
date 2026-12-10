import { expect, test } from "vitest";
import { type MenuDish, mealFor } from "../meal-for";

const dish = (dishId: string, position: number, extra: Partial<MenuDish> = {}): MenuDish => ({
  dishId,
  category: "lunch",
  position,
  isDefault: false,
  active: true,
  veg: true,
  planIds: ["veg", "bal"],
  ...extra,
});
const balanced = { id: "bal", vegOnly: false };
const vegetarian = { id: "veg", vegOnly: true };
const lunch = (tuAmount = 200) => [{ category: "lunch", tuAmount, tuUnitSize: 50 }];
const served = (plan: typeof balanced, dishes: MenuDish[]) => mealFor(plan, lunch(), dishes, () => 100)[0].dish?.dishId ?? null;

test("the marked default is served when the plan may have it", () => {
  expect(served(balanced, [dish("a", 0), dish("b", 1, { isDefault: true })])).toBe("b");
});

test("without an allowed default the lowest position is served", () => {
  expect(served(balanced, [dish("b", 1), dish("a", 0)])).toBe("a");
  expect(served(balanced, [dish("a", 0, { isDefault: true, active: false }), dish("c", 2), dish("b", 1)])).toBe("b");
});

test("a dish the plan is not linked to is never served", () => {
  expect(served(vegetarian, [dish("a", 0, { isDefault: true, planIds: ["bal"] }), dish("b", 1)])).toBe("b");
});

test("a vegetarian plan is never served a non-vegetarian dish, even when it is linked and the default", () => {
  const chicken = dish("chicken", 0, { isDefault: true, veg: false });
  expect(served(vegetarian, [chicken, dish("dal", 5)])).toBe("dal");
  expect(served(balanced, [chicken, dish("dal", 5)])).toBe("chicken");
  expect(served(vegetarian, [chicken])).toBeNull();
});

test("grams follow the item's amount, and a category with no dish has none", () => {
  const items = [...lunch(230), { category: "dinner", tuAmount: 200, tuUnitSize: 50 }];
  expect(mealFor(balanced, items, [dish("a", 0)], () => 100).map((m) => [m.item.category, m.dish?.dishId ?? null, m.grams])).toEqual([
    ["lunch", "a", 115],
    ["dinner", null, 0],
  ]);
});

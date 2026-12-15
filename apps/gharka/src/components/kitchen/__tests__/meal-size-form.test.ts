import { expect, test } from "vitest";
import { addInOrder, conversionText, stepBy } from "../meal-size-form";

test("stepping rounds and stays in range", () => {
  expect(stepBy("1.15", 0.25, 100)).toBe("1.4");
  expect(stepBy("0.25", -0.25, 100)).toBe("0.25");
  expect(stepBy("", 5, 10_000)).toBe("5");
  expect(stepBy("100", 0.25, 100)).toBe("100");
});

test("conversion wording", () => {
  expect(conversionText(0.5)).toBe("2 GU = 1 full serving");
  expect(conversionText(1)).toBe("1 GU = 1 serving");
  expect(conversionText(8)).toBe("1 GU = 8 servings");
});

test("a switched on meal goes in category order", () => {
  const order = ["breakfast", "lunch", "dinner"];
  expect(addInOrder([{ category: "dinner" }, { category: "breakfast" }], { category: "lunch" }, order).map((i) => i.category)).toEqual(["lunch", "dinner", "breakfast"]);
  expect(addInOrder([{ category: "breakfast" }], { category: "dinner" }, order).map((i) => i.category)).toEqual(["breakfast", "dinner"]);
});

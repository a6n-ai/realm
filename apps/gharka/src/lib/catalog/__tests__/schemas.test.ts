import { describe, expect, it } from "vitest";
import { recipeSchema } from "../schemas";

const recipe = (role: string) => ({ dishId: "d", planKey: "balanced", lines: [{ ingredientId: "i", role, grams: 1 }] });

describe("recipe schema", () => {
  it("takes only the workbook's roles", () => {
    expect(["B", "C", "F", "P", "V"].every((r) => recipeSchema.safeParse(recipe(r)).success)).toBe(true);
    expect(["", "X"].some((r) => recipeSchema.safeParse(recipe(r)).success)).toBe(false);
  });
});

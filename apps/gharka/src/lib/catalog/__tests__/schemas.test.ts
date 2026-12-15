import { describe, expect, it } from "vitest";
import { recipeSchema, setActiveSchema, updateCategorySchema, updatePlanSchema } from "../schemas";

const recipe = (role: string) => ({ dishId: "d", planKey: "balanced", lines: [{ ingredientId: "i", role, grams: 1 }] });

describe("recipe schema", () => {
  it("takes only the workbook's roles", () => {
    expect(["B", "C", "F", "P", "V"].every((r) => recipeSchema.safeParse(recipe(r)).success)).toBe(true);
    expect(["", "X"].some((r) => recipeSchema.safeParse(recipe(r)).success)).toBe(false);
  });
});

describe("plan, category and flag schemas", () => {
  const size = { key: "small", kcal: 1, protein: 0 };
  const plan = { id: "p", name: "Balanced", description: "", sizes: [size, { key: "xl_2", kcal: 2, protein: null }] };
  const ok = (patch: object) => updatePlanSchema.safeParse({ ...plan, ...patch }).success;

  it("takes a name of 1 to 64, a description to 500, positive whole kcal and protein from 0", () => {
    expect(ok({})).toBe(true);
    expect(ok({ name: "x".repeat(64), description: "x".repeat(500) })).toBe(true);
    expect([{ name: " " }, { name: "x".repeat(65) }, { description: "x".repeat(501) }, { sizes: [{ ...size, kcal: 0 }] }, { sizes: [{ ...size, kcal: 1.5 }] }, { sizes: [{ ...size, protein: -1 }] }, { sizes: [] }, { sizes: [size, size] }, { sizes: [{ ...size, key: "No" }] }].some(ok)).toBe(false);
  });

  it("takes a badge text of up to 24, trimmed, and a colour from the fixed list only", () => {
    expect(ok({ tagLabel: "x".repeat(24), tagColor: "amber" })).toBe(true);
    expect(["green", "amber", "red", "blue", "purple", "grey"].every((tagColor) => ok({ tagLabel: "New", tagColor }))).toBe(true);
    expect(updatePlanSchema.parse({ ...plan, tagLabel: "  New  " }).tagLabel).toBe("New");
    expect(updatePlanSchema.parse({ ...plan, tagLabel: "   " }).tagLabel).toBe("");
    expect([{ tagLabel: "x".repeat(25) }, { tagColor: "pink" }, { tagColor: "#fff" }, { tagColor: "bg-red-500" }, { tagColor: "" }].some(ok)).toBe(false);
  });

  it("takes a category label of 1 to 64 and a whole sort order", () => {
    const category = (patch: object) => updateCategorySchema.safeParse({ id: "c", label: "Lunch", sortOrder: 0, ...patch }).success;
    expect(category({})).toBe(true);
    expect([{ label: " " }, { label: "x".repeat(65) }, { sortOrder: -1 }, { sortOrder: 1.5 }].some(category)).toBe(false);
  });

  it("flags only the five catalogue kinds", () => {
    expect(setActiveSchema.safeParse({ kind: "dish", id: "d", active: false }).success).toBe(true);
    expect(setActiveSchema.safeParse({ kind: "users", id: "d", active: false }).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { dishFactLines, healthDishPhoto, parseDishDescription } from "../health-dishes";

describe("parseDishDescription", () => {
  it("reads blurb, macros and allergens", () => {
    const r = parseDishDescription("Beef over rice.\n\n620 cal · 40g protein · 81g carbs · 13g fat · Contains: Milk, Wheat");
    expect(r.blurb).toBe("Beef over rice.");
    expect(r.macros).toEqual({ kcal: 620, protein: 40, carbs: 81, fat: 13 });
    expect(r.allergens).toEqual(["Milk", "Wheat"]);
  });
  it("macros without allergens", () => {
    const r = parseDishDescription("Bowl.\n\n720 cal · 47g protein · 89g carbs · 18g fat");
    expect(r.allergens).toEqual([]);
    expect(r.macros?.protein).toBe(47);
  });
  it("allergens without macros", () => {
    const r = parseDishDescription("Salmon.\n\nContains: Fish, Soy");
    expect(r.macros).toBeNull();
    expect(r.allergens).toEqual(["Fish", "Soy"]);
  });
  it("plain description is all blurb", () => {
    expect(parseDishDescription("Just a dish.")).toEqual({ blurb: "Just a dish.", macros: null, allergens: [] });
    expect(parseDishDescription(null).blurb).toBe("");
  });
});

describe("healthDishPhoto", () => {
  it("prefers the uploaded image", () => {
    expect(healthDishPhoto({ url: "https://files.tiffingrab.ca/public/catalog/x/a.webp" }, "Tuscan Salmon Pasta")).toBe("https://files.tiffingrab.ca/public/catalog/x/a.webp");
  });
  it("falls back to the name-matched webp, then null", () => {
    expect(healthDishPhoto(null, "Tuscan Salmon Pasta")).toBe("/landing/health/tuscan-salmon-pasta.webp");
    expect(healthDishPhoto(null, "Unknown")).toBeNull();
  });
});

describe("dishFactLines", () => {
  it("gives a calories line and an allergen line", () => {
    expect(dishFactLines("Beef over rice.\n\n620 cal · 40g protein · 81g carbs · 13g fat · Contains: Milk, Wheat")).toEqual(["620 kcal · 40 g protein · 81 g carbs · 13 g fat", "Contains Milk, Wheat"]);
  });
  it("is empty for a plain description", () => {
    expect(dishFactLines("Just a blurb.")).toEqual([]);
    expect(dishFactLines(null)).toEqual([]);
  });
});

describe("per-meal nutrition fields", () => {
  const fields = { kcal: 500, protein: "30.0", carbs: "40.5", fat: "12.0" };
  it("win over the description line", () => {
    expect(parseDishDescription("Bowl.\n720 cal · 47g protein · 89g carbs · 18g fat", fields).macros).toEqual({ kcal: 500, protein: 30, carbs: 40.5, fat: 12 });
  });
  it("are ignored unless all four are set", () => {
    expect(parseDishDescription("Bowl.\n720 cal · 47g protein · 89g carbs · 18g fat", { ...fields, fat: null }).macros?.kcal).toBe(720);
  });
  it("keeps the blurb when a one-line input has joined the facts onto it", () => {
    const r = parseDishDescription("Beef over rice. 620 cal · 40g protein · 81g carbs · 13g fat · Contains: Milk");
    expect(r.blurb).toBe("Beef over rice.");
    expect(r.allergens).toEqual(["Milk"]);
  });
});

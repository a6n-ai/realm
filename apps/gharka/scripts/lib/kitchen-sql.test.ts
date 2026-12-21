import { describe, expect, it } from "vitest";
import { sheets } from "./kitchen-fixture";
import { cellDate, kitchenSql, offeredTo, planKey } from "./kitchen-sql";

describe("kitchenSql", () => {
  const { statements, counts } = kitchenSql(sheets, "org_1", 1000);
  const all = statements.join("\n");

  it("counts what it imports", () => {
    expect(counts).toEqual({ plans: 2, ingredients: 2, dishes: 2, recipeLines: 3, dishPlans: 3, mealSizes: 6, mealSizeItems: 30 });
  });

  it("stores fixed-unit integers: x10 macros and grams, fils, yield x1000", () => {
    expect(all).toContain("'idli', 'Idli', 'carb', 1, 1400, 45, 280, 6, 10,\n        600, 1000");
    expect(all).toContain("550, 650, 755");
    expect(all).toContain("7700"); // AED 77 a day
  });

  it("ticks a plan's sizes from Daily Check without reading its typed targets", () => {
    const sizes = statements.find((q) => q.startsWith("INSERT INTO plan_sizes"))!;
    expect(sizes).toContain("plan_id, size_key)");
    for (const size of ["small", "medium", "large"]) expect(sizes).toContain(`'balanced', '${size}')`);
    expect(sizes).not.toMatch(/1700|2300/);
  });

  it("scales a size and its meal size items by the workbook's factor", () => {
    const costing = sheets["Costing & Pricing"].map((r) => (r[0] === "Tier factor – S" ? [r[0], 0.9] : r));
    const sql = kitchenSql({ ...sheets, "Costing & Pricing": costing }, "org_1", 1000).statements.join("\n");
    expect(sql).toContain("'small', 'Small', 90");
    expect(sql).toContain("'balanced-small-full', 'Breakfast', 'breakfast', 180, 0");
  });

  it("escapes quotes and takes the slot and category from the dish code", () => {
    expect(all).toContain("'Idli''s Plate'");
    expect(all).toContain("'D01-BF-V1', 1, 'BF', 'breakfast', 'V1'");
  });

  it("keeps the cycle start as a date", () => {
    expect(all).toContain('"cycleStart":"2026-09-01"');
  });

  it("upserts what has ids to keep and never rewrites or deletes the app's catalogue", () => {
    expect(all.match(/ON CONFLICT\(organization_id(, key)?\) DO UPDATE/g)).toHaveLength(1 + 2 + 2); // settings, plans, ingredients
    expect(all).not.toContain("ON CONFLICT(organization_id, code)");
    // The order periods alone are replaced by the three seeds.
    expect(all.match(/DELETE FROM \w+/g)).toEqual(["DELETE FROM duration_packages"]);
    expect(all).toContain("'Monthly', 4, 'weeks'");
  });

  it("refuses a workbook that lacks a price or a fixed cost", () => {
    const without = (label: string) => ({ ...sheets, "Costing & Pricing": sheets["Costing & Pricing"].filter((r) => `${r[0]} ${r[1]}` !== label && r[0] !== label) });
    expect(() => kitchenSql(without("VEGETARIAN L"), "org_1", 1000)).toThrow("no price for VEGETARIAN L");
    expect(() => kitchenSql(without("Delivery cost / day"), "org_1", 1000)).toThrow("no deliveryPerDay");
  });

  it("reads who a dish is offered to from the calendar", () => {
    expect(all).toContain(`'["balanced","vegetarian"]'`);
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

it("refuses a vegetarian dish with a non-vegetarian ingredient", () => {
  const lines = [...sheets["Recipe Lines"], ["D01-BF-V1", 1, "BF", "V1", "Idli", "VEG", "BALANCED", "P", "chicken", "Chicken", 10, 12, 14]];
  expect(() => kitchenSql({ ...sheets, "Recipe Lines": lines }, "org_1", 1000)).toThrow("D01-BF-V1");
});

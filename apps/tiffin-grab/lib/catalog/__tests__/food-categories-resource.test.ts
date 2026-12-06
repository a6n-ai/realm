import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { foodCategories } from "@/db/schema";
import { RESOURCES } from "@/lib/catalog/resource-config";

// Session services transitively evaluate NextAuth(); stub it for the node env.
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { foodCategoryService } = await import("../catalog.service");

const def = RESOURCES["food-categories"];

describe("food-categories resource", () => {
  afterAll(async () => {
    await db.delete(foodCategories).where(eq(foodCategories.key, "zz-jain"));
  });

  it("is the first card on the catalog", () => {
    expect(Object.keys(RESOURCES)[0]).toBe("food-categories");
  });

  it("the key must be a slug", () => {
    expect(() => def.schema.parse({ key: "Jain Food", name: "Jain", template: "tiffin" })).toThrow();
    expect(() => def.schema.parse({ key: "jain", name: "Jain", template: "tiffin" })).not.toThrow();
  });

  it("key and template are read-only on edit", () => {
    const ro = def.fields.filter((f) => f.readOnlyOnEdit).map((f) => f.key);
    expect(ro).toEqual(expect.arrayContaining(["key", "template"]));
  });

  it("rejects a template that is not a built-in kind", () => {
    expect(() => def.schema.parse({ key: "jain", name: "Jain", template: "vegan" })).toThrow();
  });

  it("a blank limit or charge is null; a 0 charge stays 0", () => {
    const p = def.schema.parse({ key: "zz-jain", name: "Jain", template: "tiffin", minUnitsPerWeek: "", maxUnitsPerWeek: "", baseDeliveryCharge: "0" });
    expect(p).toMatchObject({ minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: "0.00" });
  });

  it("has fields for the weekly limits and the delivery charge, hidden from the table", () => {
    const f = Object.fromEntries(def.fields.map((x) => [x.key, x]));
    expect(def.fields.map((x) => x.key).slice(0, 6)).toEqual(["key", "name", "template", "minUnitsPerWeek", "maxUnitsPerWeek", "baseDeliveryCharge"]);
    expect(f.baseDeliveryCharge).toMatchObject({ type: "number", unit: "$", optional: true, tableHidden: true });
  });

  it("refuses min above max, checking the stored value on a patch", async () => {
    const row = await foodCategoryService.create({ key: "zz-jain", name: "Jain", template: "healthy", maxUnitsPerWeek: 6 });
    await expect(foodCategoryService.update(row.publicId, { minUnitsPerWeek: 7 })).rejects.toThrow("The weekly minimum can't be above the maximum");
    await db.delete(foodCategories).where(eq(foodCategories.key, "zz-jain"));
  });

  it("a days category's max is at most 7", async () => {
    await expect(foodCategoryService.create({ key: "zz-jain", name: "Jain", template: "tiffin", maxUnitsPerWeek: 8 })).rejects.toThrow("A plan by eating days has at most 7 a week");
  });

  it("a quantity category may go above 7", async () => {
    await expect(foodCategoryService.create({ key: "zz-jain", name: "Jain", template: "healthy", maxUnitsPerWeek: 21 })).resolves.toBeTruthy();
    await db.delete(foodCategories).where(eq(foodCategories.key, "zz-jain"));
  });

  it("retire keeps the row readable", async () => {
    const row = await foodCategoryService.create({ key: "zz-jain", name: "Jain", template: "tiffin" });
    await foodCategoryService.delete(row.publicId);
    const [after] = await db.select().from(foodCategories).where(eq(foodCategories.key, "zz-jain"));
    expect(after.active).toBe(false);
    expect(after.template).toBe("tiffin");
  });
});

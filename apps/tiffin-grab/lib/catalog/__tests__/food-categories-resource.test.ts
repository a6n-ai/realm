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

  it("retire keeps the row readable", async () => {
    const row = await foodCategoryService.create({ key: "zz-jain", name: "Jain", template: "tiffin" });
    await foodCategoryService.delete(row.publicId);
    const [after] = await db.select().from(foodCategories).where(eq(foodCategories.key, "zz-jain"));
    expect(after.active).toBe(false);
    expect(after.template).toBe("tiffin");
  });
});

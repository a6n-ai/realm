import { ValidationError } from "@foundry/commons";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { assertFoodCategory, foodCategoryRef, templateFor } from "../food-category-ref.d1";

let h: Awaited<ReturnType<typeof openD1>>;

beforeAll(async () => {
  h = await openD1();
});

afterAll(async () => {
  await h.close();
});

describe("food-category-ref.d1", () => {
  it("falls back to built-ins when food_categories table is empty and resolves templateFor", async () => {
    const refs = await foodCategoryRef(h.db);
    expect(refs.map((r) => r.key)).toEqual(["tiffin", "healthy"]);
    expect(await templateFor(h.db, "healthy")).toBe("healthy");
    expect(await templateFor(h.db, "unknown")).toBe("tiffin");
  });

  it("merges stored rows ahead of built-ins, preserves baseDeliveryCharge, and rejects unknown categories", async () => {
    await h.db.insert(s.foodCategories).values([
      { key: "jain", name: "Jain", template: "tiffin", sortOrder: 1, active: false, baseDeliveryCharge: "4.50" },
      { key: "tiffin", name: "Indian Tiffins", template: "tiffin", sortOrder: 0, active: true, baseDeliveryCharge: "2.25" },
    ] as never);

    const refs = await foodCategoryRef(h.db);
    expect(refs.map((r) => r.key)).toEqual(["tiffin", "jain", "healthy"]);
    expect(refs[0]!.baseDeliveryCharge).toBe(2.25);
    expect((await assertFoodCategory(h.db, "jain")).active).toBe(false);
    await expect(assertFoodCategory(h.db, "missing")).rejects.toThrow(ValidationError);
  });
});

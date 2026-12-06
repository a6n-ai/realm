// @vitest-db (reaches Postgres only through dynamic imports, which the config scan misses)
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { db } = await import("@/db/client");
const { discounts, foodCategories } = await import("@/db/schema");
const { eq, like } = await import("drizzle-orm");
const { invalidateFoodCategories } = await import("@/lib/catalog/food-category-ref");
const { loadDiscountData } = await import("./load");

const cleanup = async () => {
  await db.delete(discounts).where(like(discounts.key, "loadtest_%"));
  await db.update(foodCategories).set({ active: true }).where(eq(foodCategories.key, "healthy"));
  await invalidateFoodCategories();
};

describe("loadDiscountData", () => {
  beforeAll(cleanup);
  afterAll(cleanup);

  it("lists an inactive food category, tags options with theirs, and carries the meal tier", async () => {
    await db.update(foodCategories).set({ active: false }).where(eq(foodCategories.key, "healthy"));
    await invalidateFoodCategories();
    await db.insert(discounts).values({ key: "loadtest_h", name: "Health 40", kind: "duration", percent: "6", minTiffins: 40, foodCategory: "healthy" } as never);
    const data = await loadDiscountData();
    expect(data.categories.find((c) => c.key === "healthy")).toMatchObject({ name: "Health", unit: "meal", ordering: "quantity", active: false });
    expect(data.categories.find((c) => c.key === "tiffin")).toMatchObject({ unit: "tiffin", ordering: "days", active: true });
    expect(data.sizes.every((s) => typeof s.foodCategory === "string")).toBe(true);
    expect(data.dtos.find((d) => d.name === "Health 40")).toMatchObject({ foodCategory: "healthy", minTiffins: 40 });
  });
});

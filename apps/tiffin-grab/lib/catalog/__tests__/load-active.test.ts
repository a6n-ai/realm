import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveryFrequencies, foodCategories, mealSizes } from "@/db/schema";
import { invalidateFoodCategories } from "../food-category-ref";
import { TEMPLATES } from "../templates";
import { invalidateCatalogSnapshot, loadCatalogSnapshot } from "../load";

describe("loadCatalogSnapshot active filter", () => {
  let restoreId: bigint | null = null;

  beforeEach(async () => {
    const rows = await db.select().from(mealSizes).limit(1);
    if (rows[0]) {
      restoreId = rows[0].id;
      await db.update(mealSizes).set({ active: false }).where(eq(mealSizes.id, rows[0].id));
    }
  });
  afterAll(async () => {
    if (restoreId) await db.update(mealSizes).set({ active: true }).where(eq(mealSizes.id, restoreId));
  });

  it("excludes inactive meal sizes", async () => {
    if (!restoreId) return;
    const snap = await loadCatalogSnapshot();
    expect(snap.mealSizes.find((m) => m.id === restoreId)).toBeUndefined();
  });
});

describe("loadCatalogSnapshot food categories", () => {
  async function reset() {
    await db.delete(deliveryFrequencies).where(eq(deliveryFrequencies.key, "rules_test_sun"));
    await db.update(foodCategories).set({ active: true, minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null }).where(eq(foodCategories.key, "healthy"));
    await invalidateFoodCategories();
    await invalidateCatalogSnapshot();
  }
  afterAll(reset);

  it("drops delivery options of an inactive food category, as it drops its plans", async () => {
    await db.update(foodCategories).set({ active: false }).where(eq(foodCategories.key, "healthy"));
    await db.insert(deliveryFrequencies).values({ key: "rules_test_sun", name: "Rules test Sunday", daysPerWeek: 1, weekdays: ["sun"], foodCategory: "healthy" } as never);
    await invalidateFoodCategories();
    await invalidateCatalogSnapshot();
    expect((await loadCatalogSnapshot()).frequencies.some((f) => f.foodCategory === "healthy")).toBe(false);
    await reset();
  });

  it("reads each active category's limits, charge and ordering", async () => {
    await db.update(foodCategories).set({ minUnitsPerWeek: 2, maxUnitsPerWeek: 9, baseDeliveryCharge: "0.00" }).where(eq(foodCategories.key, "healthy"));
    await invalidateFoodCategories();
    await invalidateCatalogSnapshot();
    expect((await loadCatalogSnapshot()).foodCategories!.find((c) => c.key === "healthy")).toMatchObject({
      minUnitsPerWeek: 2, maxUnitsPerWeek: 9, baseDeliveryCharge: 0, ordering: TEMPLATES.healthy.ordering,
    });
    await reset();
  });
});

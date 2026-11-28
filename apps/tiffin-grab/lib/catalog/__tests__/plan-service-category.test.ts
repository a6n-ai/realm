import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveryFrequencies, foodCategories, mealSizes, orders, plans, users } from "@/db/schema";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { planService, foodCategoryService } = await import("../catalog.service");
const { loadCatalogSnapshot } = await import("../load");

const KEYS = ["zz-cat-plan", "zz-cat-off"];

afterEach(async () => {
  await db.delete(plans).where(eq(plans.key, "zz-cat-plan"));
  await db.delete(foodCategories).where(inArray(foodCategories.key, KEYS));
});

const plan = (foodCategory: string) => ({ key: "zz-cat-plan", name: "ZZ", foodCategory, allowedStartDays: ["mon"] });

describe("planService food category", () => {
  it("copies the category's template to plan_type", async () => {
    const row = await planService.create(plan("healthy"));
    expect(row.foodCategory).toBe("healthy");
    expect(row.planType).toBe("healthy");
    const edited = await planService.update(row.publicId, { foodCategory: "tiffin" });
    expect(edited.planType).toBe("tiffin");
  });

  it("a staff-made category hands its template down", async () => {
    await foodCategoryService.create({ key: "zz-cat-off", name: "Jain", template: "tiffin" });
    const row = await planService.create(plan("zz-cat-off"));
    expect(row.planType).toBe("tiffin");
    expect(row.foodCategory).toBe("zz-cat-off");
  });

  it("rejects an unknown category", async () => {
    await expect(planService.create(plan("nope"))).rejects.toThrow("food category");
  });

  it("an inactive category may get plans, so staff can set up before going live", async () => {
    const cat = await foodCategoryService.create({ key: "zz-cat-off", name: "Jain", template: "tiffin", active: false });
    const row = await planService.create(plan("zz-cat-off"));
    expect(row.foodCategory).toBe("zz-cat-off");
    await foodCategoryService.delete(cat.publicId);
    await expect(planService.update(row.publicId, { name: "Renamed" })).resolves.toMatchObject({ name: "Renamed" });
  });

  it("never takes planType from client input", async () => {
    const row = await planService.create({ ...plan("tiffin"), planType: "healthy" });
    expect(row.planType).toBe("tiffin");
    const edited = await planService.update(row.publicId, { planType: "healthy", name: "X" });
    expect(edited.planType).toBe("tiffin");
  });

  it("key and template of a category cannot change", async () => {
    const cat = await foodCategoryService.create({ key: "zz-cat-off", name: "Jain", template: "tiffin" });
    await expect(foodCategoryService.update(cat.publicId, { key: "zz-cat-off-2" })).rejects.toThrow("cannot change");
    await expect(foodCategoryService.update(cat.publicId, { template: "healthy" })).rejects.toThrow("cannot change");
    await expect(foodCategoryService.update(cat.publicId, { key: "zz-cat-off", name: "Jain 2" })).resolves.toMatchObject({ name: "Jain 2" });
  });

  it("works with an empty food_categories table (built-ins read as active)", async () => {
    const saved = await db.select().from(foodCategories).where(inArray(foodCategories.key, ["tiffin", "healthy"]));
    await db.delete(foodCategories).where(inArray(foodCategories.key, ["tiffin", "healthy"]));
    try {
      const row = await planService.create(plan("healthy"));
      expect(row.planType).toBe("healthy");
      await expect(planService.update(row.publicId, { name: "Still saves" })).resolves.toMatchObject({ name: "Still saves" });
      const snap = await loadCatalogSnapshot();
      expect(snap.plans.find((p) => p.key === "zz-cat-plan")).toBeDefined();
      expect(snap.plans.find((p) => p.key === "zz-cat-plan")?.foodCategory).toBe("healthy");
    } finally {
      if (saved.length) await db.insert(foodCategories).values(saved).onConflictDoNothing();
    }
  });

  it("refuses a category change on a plan that has orders", async () => {
    const row = await planService.create(plan("tiffin"));
    const [size] = await db.select({ id: mealSizes.id }).from(mealSizes).limit(1);
    const [freq] = await db.select({ id: deliveryFrequencies.id }).from(deliveryFrequencies).limit(1);
    const [u] = await db.insert(users).values({ email: `u${Math.random().toString(36).slice(2)}@test.invalid`, phone: "+16475557001", role: "user" }).returning();
    const [o] = await db.insert(orders).values({
      userId: u.id, planId: row.id, mealSizeId: size.id, frequencyId: freq.id, persons: 1, mealSlots: ["lunch"],
      categoryCounts: {}, durationWeeks: 1, startDate: "2099-01-05", tiffinCount: 5, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "50.00", status: "active",
      deploymentId: "SUB-ZZCAT1", fullName: "T", addressLine: "1", city: "Toronto", postalCode: "M5V 2T6",
    }).returning();
    try {
      await expect(planService.update(row.publicId, { foodCategory: "healthy" })).rejects.toThrow("has orders");
      await expect(planService.update(row.publicId, { foodCategory: "tiffin", name: "Same category" })).resolves.toMatchObject({ name: "Same category" });
    } finally {
      await db.delete(orders).where(eq(orders.id, o.id));
      await db.delete(users).where(eq(users.id, u.id));
    }
  });
});

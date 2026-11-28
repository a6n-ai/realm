import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { categoryPlans, dishCategories, plans } from "@/db/schema";
import { attachCategoryToPlans, evictTestCaches } from "@/db/test-helpers";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { dishCategoriesService } = await import("../dish-categories.service");

/** Keys this file owns, so seeded slots in the same table do not skew equality. */
const own = (rows: { key: string }[]) => rows.map((r) => r.key).filter((k) => OWN_KEYS.includes(k));

// Scope cleanup to this file's own slots. Wiping dish_categories wholesale also
// orphans the seeded category_plans rows, and every later test in the serial run
// then resolves zero categories.
const OWN_KEYS = ["breakfast", "lunch", "dinner"];

async function reset() {
  const own = await db
    .select({ id: dishCategories.id })
    .from(dishCategories)
    .where(inArray(dishCategories.key, OWN_KEYS));
  if (own.length) {
    await db.delete(categoryPlans).where(inArray(categoryPlans.categoryId, own.map((r) => r.id)));
    await db.delete(dishCategories).where(inArray(dishCategories.key, OWN_KEYS));
  }
  await evictTestCaches();
}

describe("dishCategoriesService.enabledCategories", () => {
  beforeEach(async () => {
    await reset();
    await db.insert(dishCategories).values([
      { key: "breakfast", label: "Breakfast", enabled: false, sortOrder: 0 },
      { key: "lunch", label: "Lunch", enabled: true, sortOrder: 1 },
      { key: "dinner", label: "Dinner", enabled: false, sortOrder: 2 },
    ]);
    await evictTestCaches();
    const own = await db
      .select({ id: dishCategories.id })
      .from(dishCategories)
      .where(inArray(dishCategories.key, OWN_KEYS));
    for (const c of own) await attachCategoryToPlans(c.id);
  });
  afterAll(reset);

  it("returns only enabled categories in sort order", async () => {
    const categories = await dishCategoriesService.enabledCategories();
    // Seeded slots share the table; assert only about this file's own keys.
    expect(categories.map((c) => c.key).filter((k) => OWN_KEYS.includes(k))).toEqual(["lunch"]);
  });
});

async function ensureHealthyPlan() {
  const [existing] = await db.select({ id: plans.id }).from(plans).where(eq(plans.key, "healthy")).limit(1);
  if (!existing) {
    await db.insert(plans).values({
      publicId: "pln_test_healthy",
      key: "healthy",
      name: "Healthy Plan",
      planType: "healthy",
      foodCategory: "healthy",
      allowedStartDays: ["mon", "tue", "wed", "thu", "fri"],
    }).onConflictDoNothing();
    await evictTestCaches();
  }
}

async function cleanupHealthyPlan() {
  await db.delete(plans).where(eq(plans.key, "healthy"));
  await evictTestCaches();
}

// `key` is globally unique now: a slot used by several plans is ONE row attached
// to each, rather than a duplicate row per plan type. These cover membership.
describe("dishCategoriesService plan membership", () => {
  beforeEach(async () => {
    await ensureHealthyPlan();
    await reset();
  });
  afterAll(async () => {
    await reset();
    await cleanupHealthyPlan();
  });

  async function seedSlots() {
    const rows = await db
      .insert(dishCategories)
      .values([
        { key: "breakfast", label: "Breakfast", enabled: true, sortOrder: 0 },
        { key: "lunch", label: "Lunch", enabled: true, selectable: true, sortOrder: 1 },
        { key: "dinner", label: "Dinner", enabled: false, sortOrder: 2 },
      ])
      .returning({ id: dishCategories.id, key: dishCategories.key });
    await evictTestCaches();
    return new Map(rows.map((r) => [r.key, r.id]));
  }

  it("forPlan returns only slots attached to that plan, enabled, ordered", async () => {
    const slots = await seedSlots();
    // lunch on both plans, breakfast only on healthy.
    await attachCategoryToPlans(slots.get("lunch")!, ["veg", "healthy"]);
    await attachCategoryToPlans(slots.get("breakfast")!, ["healthy"]);
    await attachCategoryToPlans(slots.get("dinner")!, ["veg"]); // disabled → excluded

    const [veg] = await db.select({ id: plans.id }).from(plans).where(eq(plans.key, "veg")).limit(1);
    const [healthy] = await db.select({ id: plans.id }).from(plans).where(eq(plans.key, "healthy")).limit(1);

    expect(own(await dishCategoriesService.forPlan(veg.id))).toEqual(["lunch"]);
    expect(own(await dishCategoriesService.forPlan(healthy.id))).toEqual(["breakfast", "lunch"]);
  });

  it("forFoodCategory unions the slots of every plan of that category, without duplicates", async () => {
    const slots = await seedSlots();
    // Attached to BOTH tiffin plans — the join would return it twice.
    await attachCategoryToPlans(slots.get("lunch")!, ["veg", "non-veg"]);
    await attachCategoryToPlans(slots.get("breakfast")!, ["healthy"]);

    expect(own(await dishCategoriesService.forFoodCategory("tiffin"))).toEqual(["lunch"]);
    expect(own(await dishCategoriesService.forFoodCategory("healthy"))).toEqual(["breakfast"]);
  });

  it("surfaces the selectable flag", async () => {
    const slots = await seedSlots();
    await attachCategoryToPlans(slots.get("lunch")!, ["veg"]);
    const [veg] = await db.select({ id: plans.id }).from(plans).where(eq(plans.key, "veg")).limit(1);
    const rows = await dishCategoriesService.forPlan(veg.id);
    expect(rows.find((r) => r.key === "lunch")?.selectable).toBe(true);
  });

  it("a slot attached to no plan is returned by no plan", async () => {
    const slots = await seedSlots();
    void slots;
    for (const p of await db.select({ id: plans.id }).from(plans)) {
      expect(own(await dishCategoriesService.forPlan(p.id))).toEqual([]);
    }
  });
});

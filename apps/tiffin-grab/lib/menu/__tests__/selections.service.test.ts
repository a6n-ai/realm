import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { WrongCategoryWeekError } from "@/lib/errors";
import { db } from "@/db/client";
import { deliveries, dishes, mealSelections, mealSizeItems, mealSizes, menuItems, menuWeeks, orderActivities, orders, users } from "@/db/schema";
import { attachDishToPlans, categoryIdFor, testPlanId, deleteNonSystemUsers } from "@/db/test-helpers";
import { loadCatalogSnapshot } from "@/lib/catalog/load";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { selectionsService } = await import("../selections.service");
const { skipDelivery } = await import("@/lib/deliveries/deliveries.service");

const FUTURE_MONDAY = (() => {
  const d = new Date(Date.now() + 56 * 86400000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
})();

const TEST_DISH_NAMES = ["Paneer", "Bhindi", "Chicken"];

let order: typeof orders.$inferSelect;
let week: typeof menuWeeks.$inferSelect;
let vegDishPublicId: string;
let vegDishPublicId2: string;
let nonvegDishPublicId: string;
let vegDishBigintId: bigint;

async function reset() {
  await db.delete(mealSelections); await db.delete(menuItems); await db.delete(menuWeeks); await db.delete(deliveries);
  await db.delete(orders); await db.delete(dishes).where(inArray(dishes.name, TEST_DISH_NAMES)); await deleteNonSystemUsers();
}

// A scheduled row for FUTURE_MONDAY, far from its cutoff — day-membership and cutoff both now
// come from the `deliveries` row, so setSelection needs one materialized here (order alone no
// longer implies a schedule).
async function seedDelivery(orderId: bigint, overrides: Partial<typeof deliveries.$inferInsert> = {}) {
  const [row] = await db.insert(deliveries).values({
    orderId, deliveryDate: FUTURE_MONDAY, status: "scheduled", cutoffAt: Date.now() + 1e9, ...overrides,
  }).returning();
  return row;
}

describe("selectionsService.setSelection", () => {
  beforeEach(async () => {
    await reset();
    const snap = await loadCatalogSnapshot();
    const vegPlanId = snap.plans.find((p) => p.key === "veg")!.id;
    // A meal size scoped to the veg plan specifically — snap.mealSizes[0] isn't
    // guaranteed to be one, and allowedDishIdsForMealSize now derives eligible
    // dishes from THIS meal size's own composition rows, not order.planId alone.
    const vegMealSize = snap.mealSizes.find((m) => m.planId === vegPlanId && m.key === "item5_regular_veg") ?? snap.mealSizes.find((m) => m.planId === vegPlanId)!;
    const [u] = await db.insert(users).values({ email: `u${Math.random().toString(36).slice(2)}@test.invalid`,  phone: "+16475557000", role: "user" }).returning();
    const [o] = await db.insert(orders).values({
      userId: u.id, planId: vegPlanId, mealSizeId: vegMealSize.id,
      frequencyId: snap.frequencies.find((f) => f.key === "5_day")!.id, persons: 1, mealSlots: ["lunch"],
      // pickIndex bounds now come from the order snapshot: sabzi=2 admits picks 1 and 2.
      categoryCounts: { sabzi: 2, rice: 1, roti: 4, raita: 1, salad: 1 },
      durationWeeks: 1, startDate: FUTURE_MONDAY, tiffinCount: 5, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "50.00", status: "active",
      deploymentId: "SUB-TEST01", fullName: "T", addressLine: "1", city: "Toronto", postalCode: "M5V 2T6",
    }).returning();
    order = o;
    await seedDelivery(o.id);
    const [w] = await db.insert(menuWeeks).values({ weekStart: FUTURE_MONDAY, status: "released", orderCutoff: new Date("2999-01-01").getTime() }).returning();
    week = w;
    const [vd] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Paneer", category: "sabzi" }).returning();
    await attachDishToPlans(vd.id);
    const [vd2] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Bhindi", category: "sabzi" }).returning();
    await attachDishToPlans(vd2.id);
    const [nd] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Chicken", category: "sabzi" }).returning();
    await attachDishToPlans(nd.id);
    vegDishPublicId = vd.publicId;
    vegDishPublicId2 = vd2.publicId;
    nonvegDishPublicId = nd.publicId;
    vegDishBigintId = vd.id;
    // "sabzi" is the seeded selectable category (veg plan's category_counts has sabzi:2); "rice" is fixed.
    await db.insert(menuItems).values({ menuWeekId: w.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), dishId: vegDishBigintId, isDefault: true });
    await db.insert(menuItems).values({ menuWeekId: w.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), dishId: vd2.id, isDefault: false });
  });
  afterAll(reset);

  it("saves a valid pick", async () => {
    await selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId });
    const [row] = await db.select().from(mealSelections).where(eq(mealSelections.orderId, order.id));
    expect(row.dishId).toBe(vegDishBigintId);
  });
  it("rejects a week of another category with WrongCategoryWeekError", async () => {
    const [healthWeek] = await db.insert(menuWeeks).values({ weekStart: FUTURE_MONDAY, foodCategory: "healthy", status: "released", orderCutoff: new Date("2999-01-01").getTime() }).returning();
    await expect(selectionsService.setSelection({ order, menuWeek: healthWeek, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(WrongCategoryWeekError);
  });
  it("rejects a week of a second category that shares the plan's template", async () => {
    const [jainWeek] = await db.insert(menuWeeks).values({ weekStart: FUTURE_MONDAY, foodCategory: "jain", status: "released", orderCutoff: new Date("2999-01-01").getTime() }).returning();
    await expect(selectionsService.setSelection({ order, menuWeek: jainWeek, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(WrongCategoryWeekError);
  });
  it("rejects a dish not on that day/slot menu", async () => {
    await expect(selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: nonvegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });
  it("rejects after cutoff (locked)", async () => {
    // Use a past week/date so the row's own snapshotted cutoff has already elapsed.
    const [pastWeek] = await db.insert(menuWeeks).values({ weekStart: "2000-01-03", status: "released", orderCutoff: 1 }).returning();
    await db.insert(menuItems).values({ menuWeekId: pastWeek.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), dishId: vegDishBigintId, isDefault: true });
    await seedDelivery(order.id, { deliveryDate: "2000-01-03", cutoffAt: Date.now() - 1000 });
    const pastOrder = { ...order, startDate: "2000-01-03" };
    await expect(selectionsService.setSelection({ order: pastOrder, menuWeek: pastWeek, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a pick on a fixed (non-selectable) category", async () => {
    // rice is selectable=false
    await db.insert(menuItems).values({ menuWeekId: week.id, dayOfWeek: "mon", categoryId: await categoryIdFor("rice"), dishId: vegDishBigintId, isDefault: true });
    await expect(selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "rice", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });
  it("rejects pickIndex above the plan's category count", async () => {
    await expect(selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 3, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });
  it("stores two distinct picks for sabzi count=2", async () => {
    await selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId });
    await selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 2, dishPublicId: vegDishPublicId2 });
    const rows = await db.select().from(mealSelections).where(eq(mealSelections.orderId, order.id));
    expect(rows.length).toBe(2);
  });

  // The upsert overwrites dishId in place, so the activity row is the ONLY record that a
  // dish was ever swapped — and the only place the outgoing dish survives.
  const activities = () =>
    db.select().from(orderActivities).where(eq(orderActivities.orderId, order.id)).orderBy(orderActivities.id);
  const pick = (dishPublicId: string) =>
    selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId });

  it("logs a meal_pick naming the dish that was replaced", async () => {
    await pick(vegDishPublicId);
    await pick(vegDishPublicId2);

    const rows = await activities();
    expect(rows.map((r) => r.type)).toEqual(["meal_pick", "meal_pick"]);
    // First pick has no predecessor; the second must carry the arrow.
    expect(rows[0].note).not.toContain("→");
    expect(rows[1].note).toContain("→");
    expect(rows[1].deliveryId).not.toBeNull();
  });

  it("writes nothing when the same dish is re-picked", async () => {
    await pick(vegDishPublicId);
    await pick(vegDishPublicId);
    expect(await activities()).toHaveLength(1);
  });

  it("rejects a pick for a paused delivery", async () => {
    await db.update(deliveries).set({ status: "paused" }).where(eq(deliveries.orderId, order.id));
    await expect(selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a pick for a skipped delivery", async () => {
    const [row] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id));
    await skipDelivery(row.publicId, 1n);
    await expect(selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a pick for a date with no delivery row for that order", async () => {
    await db.delete(deliveries).where(eq(deliveries.orderId, order.id));
    await expect(selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("accepts a pick for a scheduled delivery before its cutoffAt", async () => {
    await db.update(deliveries).set({ cutoffAt: Date.now() + 1e9 }).where(eq(deliveries.orderId, order.id));
    await selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId });
    const [row] = await db.select().from(mealSelections).where(eq(mealSelections.orderId, order.id));
    expect(row.dishId).toBe(vegDishBigintId);
  });

  it("rejects a pick for a scheduled delivery after its cutoffAt", async () => {
    await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.orderId, order.id));
    await expect(selectionsService.setSelection({ order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex: 1, dishPublicId: vegDishPublicId }))
      .rejects.toBeInstanceOf(ValidationError);
  });
});

describe("selectionsService.setSelection on a custom meal", () => {
  it("holds each sabzi pick to its own row's diet (non-veg row, then veg rows incl. an add-on)", async () => {
    await reset();
    const { findOrCreateCustomMealSize } = await import("@/db/custom-meal-fixtures");
    const snap = await loadCatalogSnapshot();
    const nonVegPlanId = await testPlanId("non-veg");
    const size = await findOrCreateCustomMealSize([
      { category: "sabzi", planKey: "non-veg", tuAmount: 1 },
      { category: "sabzi", planKey: "veg", tuAmount: 1.5 },
      { category: "sabzi", planKey: "veg", tuAmount: 1 },
    ], { actorId: null });
    const [u] = await db.insert(users).values({ email: `u${Math.random().toString(36).slice(2)}@test.invalid`, phone: "+16475557001", role: "user" }).returning();
    const [o] = await db.insert(orders).values({
      userId: u.id, planId: nonVegPlanId, mealSizeId: size.id,
      frequencyId: snap.frequencies.find((f) => f.key === "5_day")!.id, persons: 1, mealSlots: ["sabzi"],
      categoryCounts: { sabzi: 3 },
      durationWeeks: 1, startDate: FUTURE_MONDAY, tiffinCount: 5, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "50.00", status: "active",
      deploymentId: "SUB-TESTCM", fullName: "T", addressLine: "1", city: "Toronto", postalCode: "M5V 2T6",
    }).returning();
    await seedDelivery(o.id);
    const [w] = await db.insert(menuWeeks).values({ weekStart: FUTURE_MONDAY, status: "released", orderCutoff: new Date("2999-01-01").getTime() }).returning();
    const [veg] = await db.insert(dishes).values({ planId: await testPlanId("veg"), name: "Paneer", category: "sabzi" }).returning();
    const [chicken] = await db.insert(dishes).values({ planId: nonVegPlanId, name: "Chicken", category: "sabzi" }).returning();
    for (const d of [veg, chicken]) {
      await db.insert(menuItems).values({ menuWeekId: w.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), dishId: d.id, isDefault: d === veg });
    }
    const pick = (pickIndex: number, dishPublicId: string) =>
      selectionsService.setSelection({ order: o, menuWeek: w, dayOfWeek: "mon", slot: "sabzi", personIndex: 1, pickIndex, dishPublicId });

    try {
      await expect(pick(1, chicken.publicId)).resolves.not.toThrow();
      await expect(pick(3, chicken.publicId)).rejects.toThrow("doesn't match this item's diet");
      await expect(pick(3, veg.publicId)).resolves.not.toThrow();
    } finally {
      // Other suites pick fixture sizes from the catalog snapshot; a leftover custom size breaks them.
      await reset();
      await db.delete(mealSizeItems).where(eq(mealSizeItems.mealSizeId, size.id));
      await db.delete(mealSizes).where(eq(mealSizes.id, size.id));
    }
  });
});

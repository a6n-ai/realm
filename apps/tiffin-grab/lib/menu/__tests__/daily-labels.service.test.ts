import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, like } from "drizzle-orm";
import { addDaysIso } from "@foundry/commons/util/dates";
import { db } from "@/db/client";
import {
  deliveries,
  deliveryDishPicks,
  deliveryExtraTiffins,
  dishes,
  foodCategories,
  mealSelections,
  mealSizeItems,
  menuItems,
  orderAddons,
  menuWeeks,
  orders,
  payments,
  plans,
  users,
} from "@/db/schema";
import { attachDishToPlans, categoryIdFor, evictTestCaches, testPlanId } from "@/db/test-helpers";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { invalidateFoodCategories } from "@/lib/catalog/food-category-ref";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { dailyLabelSheet, dayServiceSummary } = await import("../daily-labels.service");
const { menuService } = await import("../menu.service");
const { createOrder } = await import("@/lib/orders/create-order");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

// Suites write catalog and menu rows directly; drop the caches those rows feed.
async function evictCaches() {
  await evictTestCaches();
  await menuService.evictPublishedCache();
}

// The Overview card counts labels without resolving dishes; it must always agree with the printed sheet.
async function expectSummaryMatchesSheet(date: string, labels: { mealSizeName: string }[]) {
  const sheet = new Map<string, number>();
  for (const l of labels) sheet.set(l.mealSizeName, (sheet.get(l.mealSizeName) ?? 0) + 1);
  expect((await dayServiceSummary(date)).labelsByMealSize).toEqual(sheet);
}

// A Monday far enough out that its cutoff has not elapsed.
const MONDAY = (() => {
  const d = new Date(Date.now() + 56 * 86400000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
})();

let order: typeof orders.$inferSelect;
let week: typeof menuWeeks.$inferSelect;
let paneerId: bigint;
let bhindiPublicId: string;
let mealSizeId: bigint;
let mealSizePlanId: bigint;

// Scoped to this suite's own rows, never a global wipe: these suites run in parallel against
// one database, and `delete from orders` also trips payments' FK on any seed data present.
const DEPLOYMENT = "SUB-LBL001";
const HEALTH_DEPLOYMENT = "SUB-LBL002";
const HEALTH_PLAN_KEY = "lbltest-healthy";
const JAIN_DEPLOYMENT = "SUB-LBL003";
const JAIN_PLAN_KEY = "lbltest-jain";
// Health weeks start on the Sunday before the Indian Monday.
const SUNDAY = addDaysIso(MONDAY, -1);
const USER_PREFIX = "lbl";
const DISH_PREFIX = "LBLTEST-";

async function reset() {
  const mine = await db
    .select({ id: orders.id })
    .from(orders)
    .where(inArray(orders.deploymentId, [DEPLOYMENT, HEALTH_DEPLOYMENT, JAIN_DEPLOYMENT]));
  const orderIds = mine.map((o) => o.id);

  if (orderIds.length) {
    await db.delete(mealSelections).where(inArray(mealSelections.orderId, orderIds));
    await db.delete(payments).where(inArray(payments.orderId, orderIds));
    await db.delete(deliveries).where(inArray(deliveries.orderId, orderIds));
    await db.delete(orders).where(inArray(orders.id, orderIds));
  }

  const weeks = await db
    .select({ id: menuWeeks.id })
    .from(menuWeeks)
    .where(inArray(menuWeeks.weekStart, [MONDAY, SUNDAY]));
  if (weeks.length) {
    const weekIds = weeks.map((w) => w.id);
    await db.delete(menuItems).where(inArray(menuItems.menuWeekId, weekIds));
    await db.delete(menuWeeks).where(inArray(menuWeeks.id, weekIds));
  }

  await db.delete(dishes).where(like(dishes.name, `${DISH_PREFIX}%`));
  await db.delete(plans).where(inArray(plans.key, [HEALTH_PLAN_KEY, JAIN_PLAN_KEY]));
  await db.delete(foodCategories).where(eq(foodCategories.key, JAIN_PLAN_KEY));
  await invalidateFoodCategories();
  await db.delete(users).where(like(users.email, `${USER_PREFIX}%@test.invalid`));
  await evictCaches();
}

describe("dailyLabelSheet (integration)", () => {
  beforeEach(async () => {
    await reset();
    const snap = await loadCatalogSnapshot();
    const vegSize = snap.mealSizes.find((m) => m.planKey === "veg")!;
    mealSizeId = vegSize.id;
    mealSizePlanId = vegSize.planId;

    const [u] = await db
      .insert(users)
      .values({
        email: `${USER_PREFIX}${Math.random().toString(36).slice(2)}@test.invalid`,
        phone: "+16475557001",
        role: "user",
      })
      .returning();

    const [o] = await db
      .insert(orders)
      .values({
        userId: u.id,
        deliveryInstructions: "Buzz 1185",
        planId: snap.plans.find((p) => p.key === "veg")!.id,
        mealSizeId,
        frequencyId: snap.frequencies.find((f) => f.key === "5_day")!.id,
        persons: 1,
        mealSlots: ["lunch"],
        categoryCounts: { sabzi: 2 },
        durationWeeks: 1,
        startDate: MONDAY,
        tiffinCount: 5,
        perTiffinPrice: "10.00",
        pricingSnapshot: {},
        total: "50.00",
        status: "active",
        deploymentId: DEPLOYMENT,
        fullName: "Label Tester",
        addressLine: "1 Queen St",
        city: "Toronto",
        postalCode: "M5V 2T6",
      })
      .returning();
    order = o;

    await db.insert(payments).values({
      orderId: o.id,
      amount: o.total,
      status: "simulated_paid",
      method: "simulated",
      capturedAt: Date.now(),
    });

    await db.insert(deliveries).values({
      orderId: o.id,
      deliveryDate: MONDAY,
      status: "scheduled",
      cutoffAt: Date.now() + 1e9,
    });

    const [w] = await db
      .insert(menuWeeks)
      .values({
        weekStart: MONDAY,
        status: "released",
        orderCutoff: new Date("2999-01-01").getTime(),
      })
      .returning();
    week = w;
    await evictCaches();

    const [paneer] = await db.insert(dishes).values({ planId: await testPlanId(), name: `${DISH_PREFIX}Paneer`, category: "sabzi" }).returning();
    await attachDishToPlans(paneer.id);
    const [bhindi] = await db.insert(dishes).values({ planId: await testPlanId(), name: `${DISH_PREFIX}Bhindi`, category: "sabzi" }).returning();
    await attachDishToPlans(bhindi.id);
    paneerId = paneer.id;
    bhindiPublicId = bhindi.publicId;

    const sabzi = await categoryIdFor("sabzi");
    await db.insert(menuItems).values({
      menuWeekId: w.id, dayOfWeek: "mon", categoryId: sabzi, dishId: paneer.id, isDefault: true,
    });
    await db.insert(menuItems).values({
      menuWeekId: w.id, dayOfWeek: "mon", categoryId: sabzi, dishId: bhindi.id, isDefault: false,
    });

    // Two sabzi containers at different sizes — the shape that makes pickIndex → portion
    // mapping load-bearing rather than cosmetic.
    await db.delete(mealSizeItems).where(eq(mealSizeItems.mealSizeId, mealSizeId));
    await db.insert(mealSizeItems).values([
      { mealSizeId, planId: mealSizePlanId, name: "Main", category: "sabzi", tuAmount: "1.50", sortOrder: 1 },
      { mealSizeId, planId: mealSizePlanId, name: "Side", category: "sabzi", tuAmount: "1.00", sortOrder: 2 },
    ]);
    await evictCaches();
  });
  afterAll(reset);

  describe("a non-veg sabzi add-on with a veg fallback", () => {
    const addAddon = async () => {
      await db.insert(orderAddons).values({
        orderId: order.id, addonKey: "nonveg_sabzi_12oz", addonName: "12oz Non-Veg Sabzi", category: "sabzi",
        planId: await testPlanId("non-veg"), fallbackPlanIds: [await testPlanId("veg")],
        tuAmount: "1.50", pricePerTiffin: "3.85", qty: 1, amount: "3.85",
      });
    };

    it("prints the add-on as the day's non-veg sabzi at 12oz; the meal rows keep the default", async () => {
      await addAddon();
      const [chicken] = await db.insert(dishes).values({ planId: await testPlanId("non-veg"), name: `${DISH_PREFIX}Chicken`, category: "sabzi" }).returning();
      await db.insert(menuItems).values({ menuWeekId: week.id, dayOfWeek: "mon", categoryId: await categoryIdFor("sabzi"), dishId: chicken.id, isDefault: false });

      const [label] = (await dailyLabelSheet(MONDAY)).labels;
      expect(label.lines.map((l) => [l.dish, l.portion])).toEqual([
        [`${DISH_PREFIX}Paneer`, "12oz"],
        [`${DISH_PREFIX}Paneer`, "8oz"],
        [`${DISH_PREFIX}Chicken`, "12oz"],
      ]);
    });

    it("falls back to the veg sabzi at 12oz on a day without non-veg sabzi", async () => {
      await addAddon();
      const [label] = (await dailyLabelSheet(MONDAY)).labels;
      expect(label.lines.map((l) => [l.dish, l.portion])).toEqual([
        [`${DISH_PREFIX}Paneer`, "12oz"],
        [`${DISH_PREFIX}Paneer`, "8oz"],
        [`${DISH_PREFIX}Paneer`, "12oz"],
      ]);
    });
  });

  it("returns one label per person with the day's resolved dishes", async () => {
    const sheet = await dailyLabelSheet(MONDAY);

    expect(sheet.menuWeekPublicId).toBe(week.publicId);
    expect(sheet.labels).toHaveLength(1);
    const [label] = sheet.labels;
    expect(label.customerName).toBe("Label Tester");
    expect(label.deploymentId).toBe(DEPLOYMENT);
    expect(label.deliveryNotes).toBe("Buzz 1185");
    // categoryCounts sabzi:2 → two containers, both defaulted to the menu default.
    expect(label.lines.map((l) => l.dish)).toEqual([`${DISH_PREFIX}Paneer`, `${DISH_PREFIX}Paneer`]);
    expect(label.lines.every((l) => l.defaulted)).toBe(true);
  });

  it("a day doubled by a moved-in tiffin prints one full label set per physical tiffin", async () => {
    const [delivery] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id));
    await db.insert(deliveryExtraTiffins).values({ deliveryId: delivery!.id, eatDate: MONDAY });

    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.labels).toHaveLength(2);
    expect(sheet.labels.every((l) => l.forDate === MONDAY)).toBe(true);
    expect(sheet.labels[0]!.lines.map((l) => l.dish)).toEqual(sheet.labels[1]!.lines.map((l) => l.dish));
    await expectSummaryMatchesSheet(MONDAY, sheet.labels);
  });

  it("maps each pick to its own container size", async () => {
    const [label] = (await dailyLabelSheet(MONDAY)).labels;
    // 12oz main then 8oz side, by sortOrder — not both at whichever size sorted first.
    expect(label.lines.map((l) => l.portion)).toEqual(["12oz", "8oz"]);
  });

  it("reflects a customer's pick, not just the default", async () => {
    const { selectionsService } = await import("@/lib/menu/selections.service");
    await selectionsService.setSelection({
      order, menuWeek: week, dayOfWeek: "mon", slot: "sabzi",
      personIndex: 1, pickIndex: 2, dishPublicId: bhindiPublicId,
    });

    const [label] = (await dailyLabelSheet(MONDAY)).labels;
    expect(label.lines.map((l) => l.dish)).toEqual([`${DISH_PREFIX}Paneer`, `${DISH_PREFIX}Bhindi`]);
    expect(label.lines.map((l) => l.defaulted)).toEqual([true, false]);
  });

  it("counts containers by dish AND size, the way the kitchen cooks", async () => {
    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.counts).toEqual([
      expect.objectContaining({ dish: `${DISH_PREFIX}Paneer`, portion: "12oz", count: 1 }),
      expect.objectContaining({ dish: `${DISH_PREFIX}Paneer`, portion: "8oz", count: 1 }),
    ]);
  });

  it("after a sabzi→daal swap, kitchen labels keep the remaining 8oz row (not 12oz or 24oz)", async () => {
    const { deliveryCategorySwaps } = await import("@/db/schema");
    const [dal] = await db.insert(dishes).values({ planId: await testPlanId(), name: `${DISH_PREFIX}Dal`, category: "daal" }).returning();
    await attachDishToPlans(dal.id);
    const daal = await categoryIdFor("daal");
    await db.insert(menuItems).values({
      menuWeekId: week.id, dayOfWeek: "mon", categoryId: daal, dishId: dal.id, isDefault: true,
    });
    await db.insert(mealSizeItems).values({
      mealSizeId, planId: mealSizePlanId, name: "Daal", category: "daal", tuAmount: "1.00", sortOrder: 3,
    });
    await evictCaches();

    const [delivery] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id));
    await db.insert(deliveryCategorySwaps).values({
      deliveryId: delivery!.id,
      fromCategory: "sabzi",
      toCategory: "daal",
      qtyFrom: 1,
      qtyTo: 1,
      forDate: null,
    });

    const [label] = (await dailyLabelSheet(MONDAY)).labels;
    const sabziPortions = label.lines.filter((l) => l.category === "sabzi").map((l) => l.portion);
    // Front-removed the 12oz slot; remaining sabzi is 8oz only — never collapsed to 20/24oz.
    expect(sabziPortions).toEqual(["8oz"]);
    expect(label.lines.some((l) => l.portion === "24oz" || l.portion === "20oz")).toBe(false);
    expect(label.lines.some((l) => l.category === "daal" && l.dish.includes("Dal"))).toBe(true);
  });

  it("sizes a received pick from the swap's stored exchange override", async () => {
    const { deliveryCategorySwaps } = await import("@/db/schema");
    const [dal] = await db.insert(dishes).values({ planId: await testPlanId(), name: `${DISH_PREFIX}Dal`, category: "daal" }).returning();
    await attachDishToPlans(dal.id);
    await db.insert(menuItems).values({
      menuWeekId: week.id, dayOfWeek: "mon", categoryId: await categoryIdFor("daal"), dishId: dal.id, isDefault: true,
    });
    await db.insert(mealSizeItems).values({
      mealSizeId, planId: mealSizePlanId, name: "Daal", category: "daal", tuAmount: "1.00", sortOrder: 3,
    });
    await evictCaches();

    const [delivery] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id));
    // The 12oz Sabzi given up, received as 6oz Daal (override), not a like-for-like 12oz.
    await db.insert(deliveryCategorySwaps).values({
      deliveryId: delivery!.id, fromCategory: "sabzi", toCategory: "daal", qtyFrom: 1, qtyTo: 1, fromRow: 0, receiveTu: 0.75, forDate: null,
    });

    const [label] = (await dailyLabelSheet(MONDAY)).labels;
    const portions = (c: string) => label.lines.filter((l) => l.category === c).map((l) => l.portion);
    expect(portions("sabzi")).toEqual(["8oz"]);
    expect(portions("daal")).toEqual(["8oz", "6oz"]);
  });

  it("prints a label per person on a multi-person order", async () => {
    await db.update(orders).set({ persons: 2 }).where(eq(orders.id, order.id));
    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.labels).toHaveLength(2);
    expect(sheet.labels.map((l) => l.personIndex)).toEqual([1, 2]);
    // 2 people x 2 sabzi containers.
    expect(sheet.counts.reduce((n, c) => n + c.count, 0)).toBe(4);
    await expectSummaryMatchesSheet(MONDAY, sheet.labels);
  });

  it("excludes deliveries that are not scheduled", async () => {
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.orderId, order.id));
    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.labels).toEqual([]);
    expect(sheet.counts).toEqual([]);
    await expectSummaryMatchesSheet(MONDAY, sheet.labels);
  });

  it("resolves nothing when the week is not released, rather than guessing a menu", async () => {
    await db.update(menuWeeks).set({ status: "draft" }).where(eq(menuWeeks.id, week.id));
    await evictCaches();
    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.menuWeekPublicId).toBeNull();
    expect(sheet.labels).toEqual([]);
    await expectSummaryMatchesSheet(MONDAY, sheet.labels);
  });

  it("is empty for a day with no deliveries", async () => {
    const other = new Date(`${MONDAY}T00:00:00.000Z`);
    other.setUTCDate(other.getUTCDate() + 1);
    const sheet = await dailyLabelSheet(other.toISOString().slice(0, 10));
    expect(sheet.labels).toEqual([]);
  });

  it("keeps the dish list identical to what the customer's own resolution returns", async () => {
    const { resolveDeliveryMeal } = await import("@/lib/menu/resolve-delivery-meal");
    const resolved = await resolveDeliveryMeal(order, week, "mon", 1, null);
    const expected = resolved.flatMap((c) => c.picks.map((p) => p.name));

    const [label] = (await dailyLabelSheet(MONDAY)).labels;
    expect(label.lines.map((l) => l.dish)).toEqual(expected);
    expect(paneerId).toBeDefined();
  });

  it("prints one label per covered date, tagged, and counts every carried meal", async () => {
    const tue = new Date(`${MONDAY}T00:00:00.000Z`);
    tue.setUTCDate(tue.getUTCDate() + 1);
    const TUESDAY = tue.toISOString().slice(0, 10);
    const sabzi = await categoryIdFor("sabzi");
    await db.insert(menuItems).values({
      menuWeekId: week.id, dayOfWeek: "tue", categoryId: sabzi, dishId: (
        await db.select({ id: dishes.id }).from(dishes).where(eq(dishes.publicId, bhindiPublicId))
      )[0].id, isDefault: true,
    });
    await db.update(deliveries).set({ coversDates: [MONDAY, TUESDAY], tiffinUnits: 2 }).where(eq(deliveries.orderId, order.id));

    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.labels.map((l) => [l.forDate, l.forLabel])).toEqual([[MONDAY, "For Mon"], [TUESDAY, "For Tue"]]);
    expect(sheet.labels[0].lines.map((l) => l.dish)).toEqual([`${DISH_PREFIX}Paneer`, `${DISH_PREFIX}Paneer`]);
    expect(sheet.labels[1].lines.map((l) => l.dish)).toEqual([`${DISH_PREFIX}Bhindi`, `${DISH_PREFIX}Bhindi`]);
    expect(sheet.counts.filter((c) => c.dish === `${DISH_PREFIX}Bhindi`).reduce((n, c) => n + c.count, 0)).toBe(2);
    expect(sheet.counts.reduce((n, c) => n + c.count, 0)).toBe(4);
    await expectSummaryMatchesSheet(MONDAY, sheet.labels);
  });

  it("Overview summary counts persons x covered days like the sheet, without resolving dishes", async () => {
    const tue = new Date(`${MONDAY}T00:00:00.000Z`);
    tue.setUTCDate(tue.getUTCDate() + 1);
    await db.update(orders).set({ persons: 2 }).where(eq(orders.id, order.id));
    await db.update(deliveries).set({ coversDates: [MONDAY, tue.toISOString().slice(0, 10)], tiffinUnits: 2 }).where(eq(deliveries.orderId, order.id));
    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.labels).toHaveLength(4);
    await expectSummaryMatchesSheet(MONDAY, sheet.labels);
  });

  it("legacy rows (covers_dates null) get no day tag", async () => {
    const [label] = (await dailyLabelSheet(MONDAY)).labels;
    expect(label.forLabel).toBeNull();
    expect(label.forDate).toBe(MONDAY);
  });

  it("excludes payment-review orders even when status is active", async () => {
    await db
      .update(payments)
      .set({ status: "pending_verification", capturedAt: null })
      .where(eq(payments.orderId, order.id));

    const sheet = await dailyLabelSheet(MONDAY);
    expect(sheet.labels).toEqual([]);
    expect(sheet.counts).toEqual([]);
  });

  it("labels a WordPress-prepaid plan with no payment row, but no other zero-total order", async () => {
    await db.delete(payments).where(eq(payments.orderId, order.id));
    await db.update(orders).set({ total: "0" }).where(eq(orders.id, order.id));
    expect((await dailyLabelSheet(MONDAY)).labels).toEqual([]);

    await db.update(orders).set({ deploymentId: "wc-LBL001" }).where(eq(orders.id, order.id));
    try {
      expect((await dailyLabelSheet(MONDAY)).labels).toHaveLength(1);
    } finally {
      await db.update(orders).set({ deploymentId: DEPLOYMENT }).where(eq(orders.id, order.id));
    }
  });

  describe("per-category release gates and pick counts (integration)", () => {
    let healthWeek: typeof menuWeeks.$inferSelect;

    beforeEach(async () => {
      const [veg] = await db.select().from(plans).where(eq(plans.key, "veg")).limit(1);
      const { id: _id, publicId: _pid, ...rest } = veg;
      const [hp] = await db.insert(plans).values({ ...rest, key: HEALTH_PLAN_KEY, planType: "healthy", foodCategory: "healthy" }).returning();
      const [h] = await db.insert(orders).values({ ...order, id: undefined, publicId: undefined, planId: hp.id, deploymentId: HEALTH_DEPLOYMENT }).returning();
      await db.insert(payments).values({ orderId: h.id, amount: h.total, status: "simulated_paid", method: "simulated", capturedAt: Date.now() });
      await db.insert(deliveries).values({ orderId: h.id, deliveryDate: MONDAY, status: "scheduled", cutoffAt: Date.now() + 1e9 });
      [healthWeek] = await db.insert(menuWeeks).values({ weekStart: SUNDAY, foodCategory: "healthy", status: "released", orderCutoff: new Date("2999-01-01").getTime() }).returning();
      await evictCaches();
    });

    const setIndianStatus = async (status: "draft" | "released") => {
      await db.update(menuWeeks).set({ status }).where(eq(menuWeeks.id, week.id));
      await evictCaches();
    };
    const setHealthStatus = async (status: "draft" | "released") => {
      await db.update(menuWeeks).set({ status }).where(eq(menuWeeks.id, healthWeek.id));
      await evictCaches();
    };

    it("counts and prints a Health row when only the Health week is released", async () => {
      await setIndianStatus("draft");
      const sheet = await dailyLabelSheet(MONDAY, "healthy");
      expect(sheet.weekStart).toBe(SUNDAY);
      expect(sheet.menuWeekPublicId).toBe(healthWeek.publicId);
      expect(sheet.labels).toHaveLength(1);
      expect(sheet.labels[0].orderPublicId).not.toBe(order.publicId);
      expect((await dailyLabelSheet(MONDAY)).labels).toEqual([]);
      expect([...(await dayServiceSummary(MONDAY)).labelsByMealSize.values()]).toEqual([1]);
    });

    it("leaves a Health row out when only the Indian week is released", async () => {
      await setHealthStatus("draft");
      const sheet = await dailyLabelSheet(MONDAY);
      expect(sheet.labels.map((l) => l.orderPublicId)).toEqual([order.publicId]);
      expect((await dailyLabelSheet(MONDAY, "healthy")).labels).toEqual([]);
      expect([...(await dayServiceSummary(MONDAY)).labelsByMealSize.values()]).toEqual([1]);
    });

    it("a third Indian-template category prints on the Indian Monday week and stays off the other sheets", async () => {
      await db.insert(foodCategories).values({ key: JAIN_PLAN_KEY, name: "Jain", template: "tiffin" });
      await invalidateFoodCategories();
      const [veg] = await db.select().from(plans).where(eq(plans.key, "veg")).limit(1);
      const { id: _id, publicId: _pid, ...rest } = veg;
      const [jp] = await db.insert(plans).values({ ...rest, key: JAIN_PLAN_KEY, planType: "tiffin", foodCategory: JAIN_PLAN_KEY }).returning();
      const [j] = await db.insert(orders).values({ ...order, id: undefined, publicId: undefined, planId: jp.id, deploymentId: JAIN_DEPLOYMENT }).returning();
      await db.insert(payments).values({ orderId: j.id, amount: j.total, status: "simulated_paid", method: "simulated", capturedAt: Date.now() });
      await db.insert(deliveries).values({ orderId: j.id, deliveryDate: MONDAY, status: "scheduled", cutoffAt: Date.now() + 1e9 });
      await db.insert(menuWeeks).values({ weekStart: MONDAY, foodCategory: JAIN_PLAN_KEY, status: "released", orderCutoff: new Date("2999-01-01").getTime() });
      await evictCaches();

      const jain = await dailyLabelSheet(MONDAY, JAIN_PLAN_KEY);
      expect(jain.weekStart).toBe(MONDAY);
      expect(jain.labels.map((l) => l.orderPublicId)).toEqual([j.publicId]);
      expect((await dailyLabelSheet(MONDAY)).labels.map((l) => l.orderPublicId)).toEqual([order.publicId]);
      expect((await dailyLabelSheet(MONDAY, "healthy")).labels).toHaveLength(1);
    });

    it("dishPickCounts ignores the other category", async () => {
      const sabzi = await categoryIdFor("sabzi");
      const [bhindi] = await db.select().from(dishes).where(eq(dishes.publicId, bhindiPublicId));
      await db.insert(mealSelections).values([
        { orderId: order.id, menuWeekId: week.id, dayOfWeek: "mon", categoryId: sabzi, personIndex: 1, dishId: paneerId },
        { orderId: order.id, menuWeekId: healthWeek.id, dayOfWeek: "mon", categoryId: sabzi, personIndex: 1, dishId: bhindi.id },
      ]);
      await evictCaches();
      expect(await menuService.dishPickCounts(SUNDAY, "tiffin")).toMatchObject({ [`${DISH_PREFIX}Paneer`]: 1 });
      expect(await menuService.dishPickCounts(SUNDAY, "tiffin")).not.toHaveProperty(`${DISH_PREFIX}Bhindi`);
      expect(await menuService.dishPickCounts(SUNDAY, "healthy")).toEqual({ [`${DISH_PREFIX}Bhindi`]: 1 });
    });
  });
});

describe("labels for a meal plan", () => {
  const S = startSunday();
  const TIFFIN_WEEK = addDaysIso(S, -6);

  const clear = async () => {
    await resetQuantity();
    await db.delete(menuWeeks).where(eq(menuWeeks.weekStart, TIFFIN_WEEK));
    await evictCaches();
  };
  beforeEach(clear);
  afterAll(clear);

  async function paid(orderId: bigint) {
    const [o] = await db.update(orders).set({ status: "active" }).where(eq(orders.id, orderId)).returning();
    const updated = await db.update(payments).set({ status: "simulated_paid" }).where(eq(payments.orderId, orderId)).returning();
    if (!updated.length) await db.insert(payments).values({ orderId, amount: o!.total, status: "simulated_paid", method: "simulated", capturedAt: Date.now() });
    return o!;
  }

  async function mealDelivery({ released = true } = {}) {
    const health = await seedHealth();
    if (released) await releaseHealthWeek(S, health.dishIds);
    const order = await paid((await makeQuantityOrder({ split: [7], weekdays: ["sun"] })).id);
    const [delivery] = await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.orderId, order.id)).returning();
    if (released) await db.insert(deliveryDishPicks).values({ deliveryId: delivery!.id, dishId: health.dishIds[0]!, quantity: 2 });
    await evictCaches();
    return { order, delivery: delivery! };
  }

  it("prints one label per meal, chosen before automatic, in menu order", async () => {
    const { delivery } = await mealDelivery();
    const sheet = await dailyLabelSheet(S, "healthy");
    const mine = sheet.labels.filter((l) => l.deliveryPublicId === delivery.publicId);
    expect(mine.map((l) => l.mealIndex)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(mine.map((l) => l.lines.map((x) => x.dish).join())).toEqual([0, 0, 0, 1, 2, 3, 4].map((i) => `Fx Meal ${i}`));
    expect(mine.map((l) => l.auto)).toEqual([false, false, true, true, true, true, true]);
    expect([mine[0]!.forLabel, mine[2]!.forLabel]).toEqual(["Meal 1/7", "Meal 3/7 · auto"]);
    expect(mine[0]).toMatchObject({ personIndex: 1, persons: 1, forDate: S, customerName: "Meal Buyer", mealSizeName: "Fx Meal" });
    expect(mine[0]!.lines[0]).toMatchObject({ category: "meals", categoryLabel: "Meals", portion: null, defaulted: false });
    expect(sheet.counts.find((c) => c.dish === "Fx Meal 0")!.count).toBe(3);
    expect(sheet.counts.reduce((n, c) => n + c.count, 0)).toBe(7);
    expect(sheet.missingMenu).toEqual([]);
  });

  it("lists a meal delivery with no menu instead of printing it", async () => {
    const { delivery } = await mealDelivery({ released: false });
    const sheet = await dailyLabelSheet(S, "healthy");
    expect(sheet.labels).toEqual([]);
    expect(sheet.missingMenu).toEqual([{ deliveryPublicId: delivery.publicId, customerName: "Meal Buyer" }]);
  });

  it("counts a meal delivery by its meals on the service summary, leaving Indian counts alone", async () => {
    await seedHealth();
    const snap = await loadCatalogSnapshot();
    const { publicId } = await createOrder({
      planKey: "veg",
      selections: { mealSizeId: snap.mealSizes.find((m) => m.key === "small_thali")!.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: addDaysIso(S, 1) },
      contact: { email: "lbl-indian@test.invalid", fullName: "Day Buyer", phone: "+16475550911", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
    });
    const [created] = await db.select().from(orders).where(eq(orders.publicId, publicId));
    await paid(created!.id);
    await db.delete(deliveries).where(eq(deliveries.orderId, created!.id));
    await db.insert(deliveries).values({ orderId: created!.id, deliveryDate: S, status: "scheduled", cutoffAt: Date.now() + 1e9 });
    await db.insert(menuWeeks).values({ weekStart: TIFFIN_WEEK, foodCategory: "tiffin", status: "released", orderCutoff: new Date("2999-01-01").getTime() });
    await evictCaches();
    // makeQuantityOrder clears nothing, so the Indian order stays beside the Health one.
    const before = (await dayServiceSummary(S)).labelsByCategory.get("tiffin");
    expect(before?.size).toBe(1);

    await mealDelivery();
    const after = (await dayServiceSummary(S)).labelsByCategory;
    expect(after.get("healthy")).toEqual(new Map([["Fx Meal", 7]]));
    expect(after.get("tiffin")).toEqual(before);
  });
});

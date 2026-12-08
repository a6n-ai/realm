import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const eligibility = vi.hoisted(() => ({ lookups: 0 }));
vi.mock("@/lib/menu/dish-eligibility", async (orig) => {
  const actual = await orig<typeof import("@/lib/menu/dish-eligibility")>();
  return { ...actual, allowedDishIdsForMealSize: (id: bigint) => { eligibility.lookups++; return actual.allowedDishIdsForMealSize(id); } };
});

const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks, dishes, menuItems, orders } = await import("@/db/schema");
const { testPlanId } = await import("@/db/test-helpers");
const { listDeliveries } = await import("@/lib/deliveries/deliveries.service");
const { carryPicks, eligibleDishes, fillDelivery, readMealCounts, saveMeals } = await import("../meal-picks.service");
const { makeQuantityOrder, paidDayDelivery, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

const customer = { id: null, staffAfterCutoff: false };
const staff = { id: null, staffAfterCutoff: true };

/** A 7-meal Sunday order with five released dishes. */
async function setup(o: { release?: boolean } = {}) {
  const health = await seedHealth();
  const weekId = o.release === false ? null : await releaseHealthWeek(startSunday(), health.dishIds);
  const order = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
  const [delivery] = await listDeliveries(order.id);
  const pids = new Map((await db.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes)).map((d) => [d.id, d.publicId]));
  return { health, weekId, order, delivery: delivery!, d: health.dishIds, pick: (i: number, quantity: number) => ({ dishPublicId: pids.get(health.dishIds[i]!)!, quantity }) };
}

const rows = (deliveryId: bigint) => db.select().from(deliveryDishPicks).where(eq(deliveryDishPicks.deliveryId, deliveryId)).orderBy(asc(deliveryDishPicks.dishId));
const total = async (deliveryId: bigint) => (await rows(deliveryId)).reduce((n, r) => n + r.quantity + r.autoQuantity, 0);
const passCutoff = (deliveryId: bigint) => db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.id, deliveryId));
const counts = async (deliveryId: bigint) => (await readMealCounts([deliveryId])).get(deliveryId)!;
const fill = (deliveryId: bigint) => db.transaction((tx) => fillDelivery(tx, deliveryId));

describe("meal picks", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("reports skipped for a delivery before its cutoff, and for a day order", async () => {
    const { delivery } = await setup();
    expect(await fill(delivery.id)).toBe("skipped");
    const day = await paidDayDelivery(startSunday());
    const [dayDelivery] = await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.orderId, day.id)).returning();
    expect(await fill(dayDelivery!.id)).toBe("skipped");
  });
  it("before the cutoff shows the split and saves nothing", async () => {
    const { delivery } = await setup();
    const r = await counts(delivery.id);
    expect(r.state).toBe("calculated");
    expect(r.meals.map((m) => m.auto)).toEqual([2, 2, 1, 1, 1]);
    expect(await rows(delivery.id)).toEqual([]);
  });

  it("accepts a dish that left the menu only when it is sent at 0", async () => {
    const { delivery, d, pick } = await setup();
    const off = (await db.select().from(dishes)).find((x) => !d.includes(x.id))!;
    await db.insert(deliveryDishPicks).values({ deliveryId: delivery.id, dishId: off.id, quantity: 1 });
    await expect(saveMeals(delivery.publicId, [{ dishPublicId: off.publicId, quantity: 1 }], customer)).rejects.toThrow("That dish isn't on this delivery's menu");
    await saveMeals(delivery.publicId, [pick(0, 7), { dishPublicId: off.publicId, quantity: 0 }], customer);
    expect(await total(delivery.id)).toBe(7);
  });

  it("readMealCounts returns the order's listed dishes", async () => {
    const { health, delivery } = await setup();
    expect((await counts(delivery.id)).listed).toEqual(health.dishIds);
  });

  it("readMealCounts lists no dishes without a released menu", async () => {
    const { delivery } = await setup({ release: false });
    expect(await counts(delivery.id)).toMatchObject({ state: "no-menu", listed: [] });
  });

  it("past the cutoff saves on first read, once", async () => {
    const { delivery } = await setup();
    await passCutoff(delivery.id);
    expect((await counts(delivery.id)).state).toBe("saved");
    const first = await rows(delivery.id);
    expect(first.reduce((n, r) => n + r.autoQuantity, 0)).toBe(7);
    await counts(delivery.id);
    expect((await rows(delivery.id)).map((r) => r.updatedAt)).toEqual(first.map((r) => r.updatedAt));
  });

  it("saves choices before the cutoff and splits the rest", async () => {
    const { delivery, d, pick } = await setup();
    await saveMeals(delivery.publicId, [pick(0, 4)], customer);
    const r = await counts(delivery.id);
    expect(r.meals.find((m) => m.dishId === d[0])!.chosen).toBe(4);
    expect(r.meals.reduce((n, m) => n + m.auto, 0)).toBe(3);
  });

  it("keeps the row of a dish set to 0", async () => {
    const { delivery, pick } = await setup();
    await saveMeals(delivery.publicId, [pick(0, 4)], customer);
    await saveMeals(delivery.publicId, [pick(1, 1)], customer);
    expect((await rows(delivery.id)).map((r) => r.quantity)).toEqual([0, 1]);
  });

  it("refuses more meals than the delivery holds", async () => {
    const { delivery, pick } = await setup();
    await expect(saveMeals(delivery.publicId, [pick(0, 8)], customer)).rejects.toBeInstanceOf(ValidationError);
    expect(await rows(delivery.id)).toEqual([]);
  });

  it("refuses a dish that is not listed or that the meal size cannot eat, saving nothing", async () => {
    const { delivery, weekId, pick } = await setup();
    const [veg] = await db.insert(dishes).values({ name: "Fx Veg Outsider", category: "sabzi", planId: await testPlanId() }).returning();
    await expect(saveMeals(delivery.publicId, [pick(0, 1), { dishPublicId: veg!.publicId, quantity: 1 }], customer)).rejects.toBeInstanceOf(ValidationError);
    const [item] = await db.select().from(menuItems).where(eq(menuItems.menuWeekId, weekId!)).limit(1);
    await db.insert(menuItems).values({ menuWeekId: weekId!, dayOfWeek: "sun", categoryId: item!.categoryId, dishId: veg!.id, position: 9 });
    const [order] = await db.select().from(orders).limit(1);
    expect(await eligibleDishes(order!, delivery.deliveryDate)).not.toContain(veg!.id);
    await expect(saveMeals(delivery.publicId, [{ dishPublicId: veg!.publicId, quantity: 1 }], customer)).rejects.toBeInstanceOf(ValidationError);
    expect(await rows(delivery.id)).toEqual([]);
    await db.delete(menuItems).where(eq(menuItems.dishId, veg!.id));
    await db.delete(dishes).where(eq(dishes.id, veg!.id));
  });

  it.each([-1, 1.5, Number.NaN])("refuses a quantity of %s, saving nothing", async (quantity) => {
    const { delivery, pick } = await setup();
    await expect(saveMeals(delivery.publicId, [pick(0, 1), pick(1, quantity)], customer)).rejects.toBeInstanceOf(ValidationError);
    expect(await rows(delivery.id)).toEqual([]);
  });

  it("past the cutoff only staff may edit, and the total must equal the units", async () => {
    const { delivery, pick } = await setup();
    await passCutoff(delivery.id);
    await expect(saveMeals(delivery.publicId, [pick(0, 7)], customer)).rejects.toBeInstanceOf(ValidationError);
    await expect(saveMeals(delivery.publicId, [pick(0, 6)], staff)).rejects.toBeInstanceOf(ValidationError);
    await saveMeals(delivery.publicId, [pick(0, 7)], staff);
    expect((await rows(delivery.id)).map((r) => [r.quantity, r.autoQuantity])).toEqual([[7, 0]]);
  });

  it("refuses once delivered", async () => {
    const { delivery, pick } = await setup();
    await db.update(deliveries).set({ optimoCompletionStatus: "success" }).where(eq(deliveries.id, delivery.id));
    await expect(saveMeals(delivery.publicId, [pick(0, 1)], staff)).rejects.toBeInstanceOf(ValidationError);
  });

  it("fills once when two fills run at the same time", async () => {
    const { delivery } = await setup();
    await passCutoff(delivery.id);
    const results = await Promise.all([fill(delivery.id), fill(delivery.id)]);
    expect(results.sort()).toEqual(["filled", "valid"]);
    expect(await total(delivery.id)).toBe(7);
  });

  it("refills a dish removed from the menu, keeping the other counts", async () => {
    const { delivery, weekId, d } = await setup();
    await passCutoff(delivery.id);
    await fill(delivery.id);
    await db.delete(menuItems).where(and(eq(menuItems.menuWeekId, weekId!), eq(menuItems.dishId, d[0]!)));
    expect(await fill(delivery.id)).toBe("filled");
    const after = await rows(delivery.id);
    expect(after.some((r) => r.dishId === d[0])).toBe(false);
    expect(after.map((r) => r.autoQuantity)).toEqual([3, 2, 1, 1]);
  });

  it("saves nothing without a released menu", async () => {
    const { delivery } = await setup({ release: false });
    await passCutoff(delivery.id);
    expect(await fill(delivery.id)).toBe("no-menu");
    expect((await counts(delivery.id)).state).toBe("no-menu");
    expect(await rows(delivery.id)).toEqual([]);
  });

  it("changes nothing when the choices exceed the units", async () => {
    const { delivery, d } = await setup();
    await db.insert(deliveryDishPicks).values({ deliveryId: delivery.id, dishId: d[0]!, quantity: 9 });
    await passCutoff(delivery.id);
    expect(await fill(delivery.id)).toBe("over");
    expect((await rows(delivery.id)).map((r) => [r.quantity, r.autoQuantity])).toEqual([[9, 0]]);
  });

  it("moves checkout choices onto the deliveries and drops unlisted ones", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds.slice(0, 2));
    const pids = new Map((await db.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes)).map((x) => [x.id, x.publicId]));
    const order = await makeQuantityOrder({ split: [7], weekdays: ["sun"], draftDishPicks: [{ delivery: 0, dishId: pids.get(health.dishIds[1]!)!, quantity: 2 }, { delivery: 0, dishId: pids.get(health.dishIds[4]!)!, quantity: 1 }] });
    const [delivery] = await listDeliveries(order.id);
    expect((await rows(delivery!.id)).map((r) => [r.dishId, r.quantity])).toEqual([[health.dishIds[1], 2]]);
    expect(order.draftDishPicks).toBeNull();
  });

  it("adds up a dish listed twice in the checkout choices, never past the delivery's meals", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const pids = new Map((await db.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes)).map((x) => [x.id, x.publicId]));
    const dishId = pids.get(health.dishIds[1]!)!;
    const order = await makeQuantityOrder({ split: [7], weekdays: ["sun"], draftDishPicks: [{ delivery: 0, dishId, quantity: 5 }, { delivery: 0, dishId, quantity: 5 }] });
    const [delivery] = await listDeliveries(order.id);
    expect((await rows(delivery!.id)).map((r) => [r.dishId, r.quantity])).toEqual([[health.dishIds[1], 7]]);
  });

  it("looks the week's dishes up once for deliveries that share a menu week and meal size", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const orderA = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
    const orderB = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
    const ids = [...(await listDeliveries(orderA.id)), ...(await listDeliveries(orderB.id))].map((d) => d.id);
    eligibility.lookups = 0;
    const read = await readMealCounts(ids);
    expect([...read.values()].map((r) => r.state)).toEqual(["calculated", "calculated"]);
    expect(eligibility.lookups).toBe(1);
  });

  it("carries listed choices onto the target and clears the source", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    await releaseHealthWeek(addDaysIso(startSunday(), 3), health.dishIds);
    const order = await makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"] });
    const [a, b] = await listDeliveries(order.id);
    const d0 = health.dishIds[0]!;
    await db.insert(deliveryDishPicks).values([{ deliveryId: a!.id, dishId: d0, quantity: 2 }, { deliveryId: b!.id, dishId: d0, quantity: 1, autoQuantity: 2 }]);
    await db.transaction((tx) => carryPicks(tx, a!.id, b!.id, b!.deliveryDate));
    expect((await rows(b!.id)).map((r) => [r.quantity, r.autoQuantity, r.copiedQuantity])).toEqual([[3, 0, null]]);
    expect(await rows(a!.id)).toEqual([]);
  });

  it("keeps the source and marks the copy for a holiday closure", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    await releaseHealthWeek(addDaysIso(startSunday(), 3), health.dishIds);
    const order = await makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"] });
    const [a, b] = await listDeliveries(order.id);
    await db.insert(deliveryDishPicks).values({ deliveryId: a!.id, dishId: health.dishIds[0]!, quantity: 2 });
    await db.transaction((tx) => carryPicks(tx, a!.id, b!.id, b!.deliveryDate, { keepSource: true }));
    expect((await rows(b!.id)).map((r) => [r.quantity, r.copiedQuantity])).toEqual([[2, 2]]);
    expect((await rows(a!.id)).map((r) => r.quantity)).toEqual([2]);
  });
});

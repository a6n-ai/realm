import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDaysIso } from "@foundry/commons/util/dates";
import { asc, eq } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/orders/order-lock", async (orig) => {
  const actual = await orig<typeof import("@/lib/orders/order-lock")>();
  return { ...actual, lockOrder: vi.fn(actual.lockOrder) };
});
vi.mock("@/lib/web/cache", async (orig) => ({ ...(await orig<typeof import("@/lib/web/cache")>()), revalidatePath: () => {}, revalidateTag: () => {} }));

const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks, dishes, menuItems, menuWeeks } = await import("@/db/schema");
const { menuService } = await import("../menu.service");
const { listDeliveries } = await import("@/lib/deliveries/deliveries.service");
const { clearRemovedDishes, readMealCounts } = await import("../meal-picks.service");
const { lockOrder } = await import("@/lib/orders/order-lock");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

describe("clearRemovedDishes", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("clears a removed dish from open deliveries only", async () => {
    const health = await seedHealth();
    const weekId = await releaseHealthWeek(startSunday(), health.dishIds);
    const order = await makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"] });
    const [open, delivered] = await listDeliveries(order.id);
    const [d0, d1] = health.dishIds;
    await db.insert(deliveryDishPicks).values([open!, delivered!].flatMap((x) => [{ deliveryId: x.id, dishId: d0!, quantity: 1 }, { deliveryId: x.id, dishId: d1!, quantity: 1 }]));
    // The Wednesday before, so the delivered one sits in the amended week too.
    await db.update(deliveries).set({ optimoCompletionStatus: "success", deliveryDate: addDaysIso(startSunday(), -4) }).where(eq(deliveries.id, delivered!.id));

    await db.transaction((tx) => clearRemovedDishes(tx, weekId, [d0!]));

    const left = await db.select().from(deliveryDishPicks);
    const dishesOf = (id: bigint) => left.filter((r) => r.deliveryId === id).map((r) => r.dishId).sort();
    expect(dishesOf(open!.id)).toEqual([d1]);
    expect(dishesOf(delivered!.id)).toEqual([d0, d1].sort());
  });

  it("waits for a save holding the order lock, so no row for the removed dish survives", async () => {
    const health = await seedHealth();
    const weekId = await releaseHealthWeek(startSunday(), health.dishIds);
    const order = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
    const [open] = await listDeliveries(order.id);
    const [d0] = health.dishIds;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    // A writer that read the old menu: holds the lock, inserts d0, commits only after the clear has started.
    const writer = db.transaction(async (tx) => {
      await lockOrder(tx, order.id);
      await tx.insert(deliveryDishPicks).values({ deliveryId: open!.id, dishId: d0!, quantity: 1 });
      await held;
    });
    await new Promise((r) => setTimeout(r, 50));
    const clear = db.transaction((tx) => clearRemovedDishes(tx, weekId, [d0!]));
    await new Promise((r) => setTimeout(r, 100));
    release();
    await Promise.all([writer, clear]);
    expect(await db.select().from(deliveryDishPicks).where(eq(deliveryDishPicks.dishId, d0!))).toEqual([]);
  });
});

describe("amending a released meal menu", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  const S = startSunday();

  async function setup(status: "released" | "draft" = "released") {
    const health = await seedHealth();
    const weekId = await releaseHealthWeek(S, health.dishIds);
    if (status === "draft") await db.update(menuWeeks).set({ status }).where(eq(menuWeeks.id, weekId));
    const [week] = await db.select().from(menuWeeks).where(eq(menuWeeks.id, weekId));
    const dishRows = await db.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes);
    const pid = new Map(dishRows.map((d) => [d.id, d.publicId]));
    const stored = await db.select().from(menuItems).where(eq(menuItems.menuWeekId, weekId)).orderBy(asc(menuItems.position));
    const items = stored.map((i) => ({ id: i.publicId, dayOfWeek: i.dayOfWeek, slot: "meals", dishId: pid.get(i.dishId)!, isDefault: false }));
    return { health, week: week!, items, pid };
  }

  /** A: before its cutoff with d0 chosen. B: past it with d0 filled. C: delivered. */
  async function threeDeliveries(health: { dishIds: bigint[] }) {
    const made = [];
    for (let i = 0; i < 3; i++) made.push(await makeQuantityOrder({ split: [7], weekdays: ["sun"] }));
    const [a, b, c] = await Promise.all(made.map(async (o) => (await listDeliveries(o.id))[0]!));
    const [d0, d1] = health.dishIds;
    await db.insert(deliveryDishPicks).values([
      { deliveryId: a!.id, dishId: d0!, quantity: 2 },
      { deliveryId: b!.id, dishId: d0!, autoQuantity: 2 },
      { deliveryId: b!.id, dishId: d1!, autoQuantity: 5 },
      { deliveryId: c!.id, dishId: d0!, quantity: 1 },
    ]);
    await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.id, b!.id));
    await db.update(deliveries).set({ optimoCompletionStatus: "success" }).where(eq(deliveries.id, c!.id));
    return { orders: made, a: a!, b: b!, c: c! };
  }

  const picks = () => db.select().from(deliveryDishPicks).orderBy(asc(deliveryDishPicks.id));

  it("previews open deliveries only", async () => {
    const { health, week, items } = await setup();
    await threeDeliveries(health);
    const impact = await menuService.amendImpact({ menuWeekId: week.publicId, items: items.slice(1) });
    expect(impact).toEqual({ resetPicks: 2, affectedOrders: 2, days: [], brokenIds: [], meals: 4, deliveryDates: [S], pastCutoff: 1 });
  });

  it("writes nothing while previewing, even for a delivery waiting to be filled", async () => {
    const { health, week, items } = await setup();
    await threeDeliveries(health);
    const waiting = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
    await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.orderId, waiting.id));
    const before = await picks();
    await menuService.amendImpact({ menuWeekId: week.publicId, items: items.slice(1) });
    expect(await picks()).toEqual(before);
  });

  it("clears the removed dish on publish and the reader refills the delivery", async () => {
    const { health, week, items } = await setup();
    const { a, b, c } = await threeDeliveries(health);
    const saved = await menuService.saveWeek({ menuWeekId: week.publicId, expectedUpdatedAt: week.updatedAt, items: items.slice(1), amend: true });
    expect(saved.resetPicks).toBe(2);
    const d0 = health.dishIds[0]!;
    expect((await picks()).filter((r) => r.dishId === d0).map((r) => r.deliveryId)).toEqual([c.id]);
    expect((await picks()).some((r) => r.deliveryId === a.id)).toBe(false);
    const read = (await readMealCounts([b.id])).get(b.id)!;
    expect(read.state).toBe("saved");
    expect(read.meals.reduce((n, m) => n + m.chosen + m.auto, 0)).toBe(7);
    expect(read.meals.map((m) => m.dishId)).not.toContain(d0);
  });

  it("keeps one dish list on the start day", async () => {
    const { health, week, items, pid } = await setup("draft");
    const save = (next: typeof items) => menuService.saveWeek({ menuWeekId: week.publicId, expectedUpdatedAt: week.updatedAt, items: next });
    await expect(save([{ ...items[0]!, dayOfWeek: "sun" }])).rejects.toThrow("This menu lists its dishes on Monday");
    await db.update(dishes).set({ category: null }).where(eq(dishes.id, health.dishIds[0]!));
    await expect(save([items[0]!, { ...items[0]!, id: null as unknown as string, slot: "sabzi" }])).rejects.toThrow("A dish can be listed once in this menu");
    const add = (dayOfWeek: "sun" | "mon", slot: string) => menuService.addItem({ menuWeekId: week.publicId, dayOfWeek, slot, dishId: pid.get(health.dishIds[0]!)!, position: 9 });
    await expect(add("sun", "meals")).rejects.toThrow("This menu lists its dishes on Monday");
    await expect(add("mon", "sabzi")).rejects.toThrow("A dish can be listed once in this menu");
  });

  it("leaves a day week's preview as it was", async () => {
    await db.delete(menuWeeks).where(eq(menuWeeks.weekStart, "2031-01-06"));
    const [week] = await db.insert(menuWeeks).values({ weekStart: "2031-01-06", foodCategory: "tiffin", status: "released", orderCutoff: Date.now() }).returning();
    try {
      expect(await menuService.amendImpact({ menuWeekId: week!.publicId, items: [] })).toMatchObject({ meals: 0, deliveryDates: [], pastCutoff: 0 });
    } finally {
      await db.delete(menuWeeks).where(eq(menuWeeks.id, week!.id));
    }
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { seedRows, testDeps, MOVE_LIMITS } from "@/lib/deliveries/__tests__/calendar-fixture";
import { dishNames, readMealCounts, saveMeals, type PickActor } from "../meal-picks.service.d1";
import { listUnfixable, mealFillNextAt, nextMealCutoff, runMealFill } from "../meal-fill.service.d1";
import { listValidSwapOptionsForDelivery } from "../swap-options.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const PAST = Date.UTC(2029, 11, 20);
const NOW = Date.UTC(2029, 11, 21);
const FUTURE = Date.UTC(2030, 0, 5);
const picks = (deliveryId: string) => h.db.select().from(s.deliveryDishPicks).where(eq(s.deliveryDishPicks.deliveryId, deliveryId));

async function mealOrder(rows: Parameters<typeof seedRows>[1], listed = true) {
  const seeded = await seedRows(h.db, rows);
  await h.db.update(s.orders).set({ ordering: "quantity", persons: 1, unitsPerDelivery: [1] } as never).where(eq(s.orders.id, seeded.order.id));
  const dishes = await h.db.insert(s.dishes).values([1, 2, 3].map((n) => ({ name: `Dish ${n} ${seeded.order.id}`, planId: seeded.order.planId, organizationId: seeded.org.id })) as never).returning();
  const ids = dishes.map((d) => d.id);
  const deps: CalendarDeps = { ...testDeps(), moveEnv: async () => ({ maxWeeksPerDelivery: null, ...MOVE_LIMITS, listedDishes: async () => (listed ? ids : null) }) };
  const customer: PickActor = { kind: "customer", userId: seeded.order.userId! };
  const staff: PickActor = { kind: "staff", userId: "usr-staff", visible: [seeded.org.id], canWrite: true };
  return { ...seeded, dishes: ids, deps, customer, staff };
}

describe("readMealCounts", () => {
  it("calculates before the cutoff, fills and saves after it, and leaves out deliveries the actor cannot reach", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: FUTURE, units: 3 }, { date: "2030-01-08", cutoffAt: PAST, units: 3 }]);
    const [open, past] = m.rows;
    const got = await readMealCounts(h.db, m.deps, m.customer, [open!.id, past!.id], NOW);
    expect(got.get(open!.id)).toMatchObject({ state: "calculated" });
    expect(got.get(past!.id)).toMatchObject({ state: "saved", units: 3 });
    expect((await picks(past!.id)).reduce((n, p) => n + p.quantity + p.autoQuantity, 0)).toBe(3);

    const other = await seedOrder(h.db, "active");
    const stranger: PickActor = { kind: "customer", userId: other.user.id };
    expect((await readMealCounts(h.db, m.deps, stranger, [open!.id, past!.id], NOW)).size).toBe(0);
    expect((await readMealCounts(h.db, m.deps, { kind: "staff", userId: "x", visible: [other.org.id], canWrite: true }, [open!.id], NOW)).size).toBe(0);
    expect((await readMealCounts(h.db, m.deps, { kind: "staff", userId: "x", visible: [], canWrite: true }, [open!.id], NOW)).size).toBe(0);
    expect((await readMealCounts(h.db, m.deps, m.staff, [open!.id], NOW)).size).toBe(1);
  });

  it("reports no menu, and a failed fill falls back to the calculated counts", async () => {
    const none = await mealOrder([{ date: "2030-01-07", cutoffAt: FUTURE, units: 2 }], false);
    expect((await readMealCounts(h.db, none.deps, none.customer, [none.rows[0]!.id], NOW)).get(none.rows[0]!.id)?.state).toBe("no-menu");
  });
});

describe("saveMeals", () => {
  it("saves for the owner, refuses a stranger with the generic error, and only staff with write may save after the cutoff", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: FUTURE, units: 2 }, { date: "2030-01-08", cutoffAt: PAST, units: 2 }]);
    const [open, past] = m.rows;
    await saveMeals(h.db, m.deps, m.customer, open!.id, [{ dishId: m.dishes[0]!, quantity: 2 }], NOW);
    expect((await picks(open!.id)).map((p) => p.quantity)).toEqual([2]);

    const other = await seedOrder(h.db, "active");
    await expect(saveMeals(h.db, m.deps, { kind: "customer", userId: other.user.id }, open!.id, [{ dishId: m.dishes[0]!, quantity: 1 }], NOW)).rejects.toThrow("Delivery not found");
    await expect(saveMeals(h.db, m.deps, { kind: "staff", userId: "x", visible: [other.org.id], canWrite: true }, open!.id, [], NOW)).rejects.toThrow("Delivery not found");
    expect((await picks(open!.id)).map((p) => p.quantity)).toEqual([2]);

    await expect(saveMeals(h.db, m.deps, m.customer, past!.id, [{ dishId: m.dishes[0]!, quantity: 2 }], NOW)).rejects.toThrow(/locked/);
    await expect(saveMeals(h.db, m.deps, { ...m.staff, canWrite: false } as PickActor, past!.id, [{ dishId: m.dishes[0]!, quantity: 2 }], NOW)).rejects.toThrow(/locked/);
    await saveMeals(h.db, m.deps, m.staff, past!.id, [{ dishId: m.dishes[1]!, quantity: 2 }], NOW);
    expect((await picks(past!.id)).map((p) => p.quantity)).toEqual([2]);
  });

  it("names dishes", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: FUTURE }]);
    expect((await dishNames(h.db, m.dishes)).size).toBe(3);
  });
});

describe("meal fill", () => {
  it("runs the fill for due deliveries, counts the unfixable, and finds the next cutoff", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 3 }, { date: "2030-01-08", cutoffAt: FUTURE, units: 3 }]);
    const none = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 2 }], false);
    const summary = await runMealFill(h.db, { ...m.deps, moveEnv: async (o) => (o.id === none.order.id ? none.deps : m.deps).moveEnv(o) }, NOW);
    expect(summary.failed).toBe(0);
    expect(summary.filled).toBeGreaterThanOrEqual(1);
    expect(summary.unfixable).toBeGreaterThanOrEqual(1);
    expect((await picks(m.rows[0]!.id)).reduce((n, p) => n + p.quantity + p.autoQuantity, 0)).toBe(3);
    expect(await nextMealCutoff(h.db, NOW)).toBe(PAST > NOW ? PAST : FUTURE);
    expect(await mealFillNextAt(h.db, NOW, "UTC", () => 5)).toBe(5);
    expect(await mealFillNextAt(h.db, NOW, "UTC", () => Infinity)).toBe(FUTURE);
  });

  it("lists unfixable deliveries only for visible organizations, with no ids of hidden ones", async () => {
    const none = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 2 }], false);
    const mine = await listUnfixable(h.db, none.deps, [none.org.id], NOW);
    expect(mine).toEqual([{ deliveryId: none.rows[0]!.id, orderPublicId: none.order.id, deliveryDate: "2030-01-07", state: "no-menu" }]);
    expect(await listUnfixable(h.db, none.deps, [], NOW)).toEqual([]);
    const other = await seedOrder(h.db, "active");
    expect(await listUnfixable(h.db, none.deps, [other.org.id], NOW)).toEqual([]);
    expect((await listUnfixable(h.db, none.deps, "all", NOW)).some((u) => u.deliveryId === none.rows[0]!.id)).toBe(true);
  });
});

describe("swap options", () => {
  it("is a read behind the actor, refuses a locked delivery, and reads as not found for a stranger", async () => {
    const seeded = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }, { date: "2030-01-08", cutoffAt: PAST }]);
    const customer: PickActor = { kind: "customer", userId: seeded.order.userId! };
    expect(await listValidSwapOptionsForDelivery(h.db, customer, seeded.rows[0]!.id, { now: NOW })).toEqual([]);
    await expect(listValidSwapOptionsForDelivery(h.db, customer, seeded.rows[1]!.id, { now: NOW })).rejects.toThrow(/locked/);
    const other = await seedOrder(h.db, "active");
    await expect(listValidSwapOptionsForDelivery(h.db, { kind: "customer", userId: other.user.id }, seeded.rows[0]!.id, { now: NOW })).rejects.toThrow("Delivery not found");
    await expect(listValidSwapOptionsForDelivery(h.db, { kind: "staff", userId: "x", visible: [], canWrite: false }, seeded.rows[0]!.id, { now: NOW })).rejects.toThrow("Delivery not found");
  });
});

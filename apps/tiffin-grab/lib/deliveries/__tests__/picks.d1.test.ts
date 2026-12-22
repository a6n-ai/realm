import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { clearRemovedDishes, fillDelivery, saveMeals } from "../calendar/picks";
import { seedRows, testDeps, MOVE_LIMITS } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const PAST = Date.UTC(2029, 11, 20);
const NOW = Date.UTC(2029, 11, 21);
const FUTURE = Date.UTC(2030, 0, 5);
const picks = (deliveryId: string) => h.db.select().from(s.deliveryDishPicks).where(eq(s.deliveryDishPicks.deliveryId, deliveryId));

/** A meal order (ordering = quantity) with three dishes on the released menu, and a date → listed-dishes seam. */
async function mealOrder(rows: Parameters<typeof seedRows>[1], listed = true) {
  const seeded = await seedRows(h.db, rows);
  await h.db.update(s.orders).set({ ordering: "quantity", persons: 1, unitsPerDelivery: [1] } as never).where(eq(s.orders.id, seeded.order.id));
  const dishes = await h.db.insert(s.dishes).values([1, 2, 3].map((n) => ({ name: `Dish ${n} ${seeded.order.id}`, planId: seeded.order.planId, organizationId: seeded.org.id })) as never).returning();
  const ids = dishes.map((d) => d.id);
  const deps = { ...testDeps(), moveEnv: async () => ({ maxWeeksPerDelivery: null, ...MOVE_LIMITS, listedDishes: async () => (listed ? ids : null) }) };
  return { ...seeded, dishes: ids, deps };
}

describe("fillDelivery", () => {
  it("spreads the missing meals over the listed dishes after the cutoff, keeping what was chosen, once", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 4 }]);
    const [mon] = m.rows;
    await h.db.insert(s.deliveryDishPicks).values({ deliveryId: mon!.id, dishId: m.dishes[1]!, quantity: 2, organizationId: m.org.id } as never);
    expect(await fillDelivery(h.db, mon!.id, m.deps, NOW)).toBe("filled");
    const got = Object.fromEntries((await picks(mon!.id)).map((p) => [p.dishId, [p.quantity, p.autoQuantity]]));
    expect(got[m.dishes[1]!]).toEqual([2, 1]); // 4 meals, 2 chosen, 2 missing over 3 dishes: 1,1,0
    expect(Object.values(got).reduce((n, [q, a]) => n + q! + a!, 0)).toBe(4);
    expect(await fillDelivery(h.db, mon!.id, m.deps, NOW)).toBe("valid");
  });

  it("drops saved meals of a dish that left the menu, and refuses to touch an open day, a delivered one or a day with no menu", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 2 }, { date: "2030-01-08", cutoffAt: FUTURE, units: 2 }]);
    const [mon, tue] = m.rows;
    const gone = (await h.db.insert(s.dishes).values({ name: `Gone ${m.order.id}`, planId: m.order.planId, organizationId: m.org.id } as never).returning())[0]!;
    await h.db.insert(s.deliveryDishPicks).values({ deliveryId: mon!.id, dishId: gone.id, quantity: 1, organizationId: m.org.id } as never);
    expect(await fillDelivery(h.db, mon!.id, m.deps, NOW)).toBe("filled");
    expect((await picks(mon!.id)).some((p) => p.dishId === gone.id)).toBe(false);
    expect(await fillDelivery(h.db, tue!.id, m.deps, NOW)).toBe("skipped");
    const none = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 2 }], false);
    expect(await fillDelivery(h.db, none.rows[0]!.id, none.deps, NOW)).toBe("no-menu");
    const done = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 2 }]);
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "success" }).where(eq(s.deliveries.id, done.rows[0]!.id));
    expect(await fillDelivery(h.db, done.rows[0]!.id, done.deps, NOW)).toBe("skipped");
  });

  it("two simultaneous fills write the counts once", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: PAST, units: 3 }]);
    const res = await Promise.all([fillDelivery(h.db, m.rows[0]!.id, m.deps, NOW), fillDelivery(h.db, m.rows[0]!.id, m.deps, NOW)]);
    expect(res.toSorted()).toEqual(["filled", "valid"]);
    expect((await picks(m.rows[0]!.id)).reduce((n, p) => n + p.quantity + p.autoQuantity, 0)).toBe(3);
  });
});

describe("saveMeals", () => {
  it("saves a customer's counts before the cutoff, zeroes a row left out, and adds new dishes", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: FUTURE, units: 3 }]);
    const [mon] = m.rows;
    await saveMeals(h.db, mon!.id, [{ dishId: m.dishes[0]!, quantity: 2 }], { id: "usr_c", staffAfterCutoff: false }, m.deps, NOW);
    await saveMeals(h.db, mon!.id, [{ dishId: m.dishes[1]!, quantity: 3 }], { id: "usr_c", staffAfterCutoff: false }, m.deps, NOW);
    const got = Object.fromEntries((await picks(mon!.id)).map((p) => [p.dishId, p.quantity]));
    expect(got).toEqual({ [m.dishes[0]!]: 0, [m.dishes[1]!]: 3 });
  });

  it("refuses too many meals, an unlisted dish, a locked day for a customer, and a short count for staff", async () => {
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: FUTURE, units: 2 }, { date: "2030-01-08", cutoffAt: PAST, units: 2 }]);
    const [open, locked] = m.rows;
    const as = { id: null, staffAfterCutoff: false };
    await expect(saveMeals(h.db, open!.id, [{ dishId: m.dishes[0]!, quantity: 3 }], as, m.deps, NOW)).rejects.toThrow(/holds 2 meals/);
    await expect(saveMeals(h.db, open!.id, [{ dishId: "dsh_nope", quantity: 1 }], as, m.deps, NOW)).rejects.toThrow(/isn't on this delivery's menu/);
    await expect(saveMeals(h.db, locked!.id, [{ dishId: m.dishes[0]!, quantity: 2 }], as, m.deps, NOW)).rejects.toThrow(/locked/);
    await expect(saveMeals(h.db, locked!.id, [{ dishId: m.dishes[0]!, quantity: 1 }], { id: null, staffAfterCutoff: true }, m.deps, NOW)).rejects.toThrow(/Account for all 2 meals/);
    await expect(saveMeals(h.db, open!.id, [{ dishId: m.dishes[0]!, quantity: 1 }, { dishId: m.dishes[0]!, quantity: 1 }], as, m.deps, NOW)).rejects.toThrow(/listed once/);
    await saveMeals(h.db, locked!.id, [{ dishId: m.dishes[0]!, quantity: 2 }], { id: null, staffAfterCutoff: true }, m.deps, NOW);
    expect(await picks(open!.id)).toHaveLength(0);
  });

  it("is refused on a days plan, a delivered day and a day that is not going out", async () => {
    const days = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }]);
    await expect(saveMeals(h.db, days.rows[0]!.id, [], { id: null, staffAfterCutoff: false }, testDeps(), NOW)).rejects.toThrow(/doesn't choose meals/);
    const m = await mealOrder([{ date: "2030-01-07", cutoffAt: FUTURE }, { date: "2030-01-08", cutoffAt: FUTURE, status: "skipped" }]);
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "success" }).where(eq(s.deliveries.id, m.rows[0]!.id));
    await expect(saveMeals(h.db, m.rows[0]!.id, [], { id: null, staffAfterCutoff: false }, m.deps, NOW)).rejects.toThrow(/already delivered/);
    await expect(saveMeals(h.db, m.rows[1]!.id, [], { id: null, staffAfterCutoff: false }, m.deps, NOW)).rejects.toThrow(/isn't going out/);
  });
});

describe("clearRemovedDishes", () => {
  it("removes the dropped dishes' choices from open deliveries of that week only", async () => {
    const m = await mealOrder([{ date: "2030-01-08", cutoffAt: FUTURE, units: 2 }, { date: "2030-01-15", cutoffAt: FUTURE, units: 2 }, { date: "2030-01-09", cutoffAt: FUTURE, units: 2, status: "skipped" }]);
    const [inWeek, nextWeek] = m.rows;
    const [week] = await h.db.insert(s.menuWeeks).values({ weekStart: "2030-01-07", foodCategory: "tiffin", status: "released", orderCutoff: 1 } as never).returning().catch(async () => [(await h.db.select().from(s.menuWeeks).where(eq(s.menuWeeks.weekStart, "2030-01-07")))[0]!]);
    for (const d of [inWeek!, nextWeek!]) {
      await h.db.insert(s.deliveryDishPicks).values([{ deliveryId: d.id, dishId: m.dishes[0]!, quantity: 1, organizationId: m.org.id }, { deliveryId: d.id, dishId: m.dishes[1]!, quantity: 1, organizationId: m.org.id }] as never);
    }
    const res = await clearRemovedDishes(h.db, week!.id, [m.dishes[0]!], m.deps, NOW);
    expect(res.failed).toEqual([]);
    expect((await picks(inWeek!.id)).map((p) => p.dishId)).toEqual([m.dishes[1]]);
    expect(await picks(nextWeek!.id)).toHaveLength(2);
    expect(await clearRemovedDishes(h.db, week!.id, [], m.deps, NOW)).toEqual({ orders: 0, failed: [] });
  });
});

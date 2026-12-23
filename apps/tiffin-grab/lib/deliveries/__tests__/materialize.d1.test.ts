import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { materializeDeliveries } from "../calendar/materialize";
import { NOW_2029, testDeps, MOVE_LIMITS } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const rows = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const make = async (patch: Partial<typeof s.orders.$inferInsert> = {}) => {
  const { order } = await seedOrder(h.db, "pending");
  if (Object.keys(patch).length) await h.db.update(s.orders).set(patch as never).where(eq(s.orders.id, order.id));
  return order;
};
const run = (orderId: string, deps = testDeps()) => materializeDeliveries(h.db, orderId, deps, NOW_2029);

describe("materializeDeliveries", () => {
  it("writes one row per delivery day over the plan weeks, with cutoffs, org and units", async () => {
    const order = await make(); // 4 weeks from Mon 2026-12-21, Mon-Fri, 20 tiffins
    expect(await run(order.id)).toBe(20);
    const got = await rows(order.id);
    expect(got).toHaveLength(20);
    expect(got.map((r) => r.deliveryDate).sort()[0]).toBe("2026-12-21");
    expect(got.every((r) => r.status === "scheduled" && r.tiffinUnits === 1 && r.organizationId === order.organizationId && r.cutoffAt > 0)).toBe(true);
  });

  it("is idempotent, and two racing calls write once", async () => {
    const order = await make();
    expect(await run(order.id)).toBe(20);
    expect(await run(order.id)).toBe(0);
    const racing = await make();
    const res = await Promise.allSettled([run(racing.id), run(racing.id)]);
    expect(res.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await rows(racing.id)).toHaveLength(20);
  });

  it("writes nothing for an order that was cancelled before it ran", async () => {
    const order = await make({ status: "cancelled" });
    expect(await run(order.id)).toBe(0);
    expect(await rows(order.id)).toHaveLength(0);
  });

  it("refuses a plan that disagrees with the price or the frequency, writing nothing", async () => {
    const priced = await make({ tiffinCount: 21, eatingDays: ["mon", "tue", "wed", "thu", "fri"] });
    await expect(run(priced.id)).rejects.toThrow(/priced for 21/);
    expect(await rows(priced.id)).toHaveLength(0);
    const freq = await make();
    await expect(run(freq.id, testDeps({ daysPerWeek: 4 }))).rejects.toThrow(/declares 4 days\/week but resolves to 5/);
    expect(await rows(freq.id)).toHaveLength(0);
  });

  it("a trial lands on its weekdays", async () => {
    const order = await make({ trialLength: 3, trialWeekdays: ["mon", "wed", "fri"], tiffinCount: 3, durationWeeks: 1 });
    expect(await run(order.id)).toBe(3);
    expect((await rows(order.id)).map((r) => r.deliveryDate).sort()).toEqual(["2026-12-21", "2026-12-23", "2026-12-25"]);
  });

  it("a meal order spreads its split and moves the checkout's dish picks onto the new days, first to first", async () => {
    const { order, org } = await seedOrder(h.db, "pending");
    const [dish] = await h.db.insert(s.dishes).values({ name: `Dal ${order.id}`, planId: order.planId, organizationId: org.id } as never).returning();
    await h.db.update(s.orders).set({
      ordering: "quantity", persons: 1, durationWeeks: 1, tiffinCount: 5, unitsPerDelivery: [1, 1, 1, 1, 1],
      draftDishPicks: [{ delivery: 0, dishId: dish!.id, quantity: 1 }, { delivery: 1, dishId: dish!.id, quantity: 9 }, { delivery: 2, dishId: "dsh_unlisted", quantity: 1 }],
    } as never).where(eq(s.orders.id, order.id));
    const deps = { ...testDeps(), moveEnv: async () => ({ maxWeeksPerDelivery: null, ...MOVE_LIMITS, listedDishes: async () => [dish!.id] }) };
    expect(await run(order.id, deps)).toBe(5);
    const dates = (await rows(order.id)).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
    const picks = await h.db.select().from(s.deliveryDishPicks);
    const byDelivery = (id: string) => picks.filter((p) => p.deliveryId === id);
    expect(byDelivery(dates[0]!.id).map((p) => p.quantity)).toEqual([1]);
    expect(byDelivery(dates[1]!.id).map((p) => p.quantity)).toEqual([1]); // capped at the day's meals
    expect(byDelivery(dates[2]!.id)).toHaveLength(0); // a dish not on that day's menu is dropped
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.draftDishPicks).toBeNull();
  });
});

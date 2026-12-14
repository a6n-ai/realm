import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { NOW_2029, seedRows, testDeps } from "@/lib/deliveries/__tests__/calendar-fixture";
import {
  activateOrder, cancelOrder, changeEatingDays, changeStartDate, countMigratedWaiting, listCustomerOrderActivities, listOrderActivities, readOrder, startAllMigrated, startChangeBlocker, startMigrated,
  START_PAST_CUTOFF, type OrdersOutside, type StaffActor,
} from "../orders.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const FUTURE = Date.UTC(2030, 0, 5);
const awarded: string[] = [];
const out = (): OrdersOutside => ({
  deps: testDeps(),
  app: async () => ({ timezone: "UTC", cutoffHour: 17, minTiffinsPerWeek: 1, maxTiffinsPerWeek: 7 }),
  start: { foodCategory: async () => "tiffin", startDateFor: async (_d, o) => o.startDate, assertStartable: async () => {}, scheduleDeliveries: async () => {}, flag: async () => {} },
  award: async (_db, o) => { awarded.push(o.id); },
  now: NOW_2029,
});
const staffOf = (orgId: string): StaffActor => ({ userId: "usr-staff", visible: [orgId] });
const deliveriesOf = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const orderOf = async (id: string) => (await h.db.select().from(s.orders).where(eq(s.orders.id, id)))[0]!;
const units = (rows: { tiffinUnits: number }[]) => rows.reduce((n, r) => n + r.tiffinUnits, 0);

describe("activateOrder", () => {
  it("starts a waitlisted plan with its rows and activity in one batch, hides it from a stranger, and refuses a second start", async () => {
    const m = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ status: "waitlisted", startDate: "2030-01-07" }).where(eq(s.orders.id, m.order.id));
    const other = await seedOrder(h.db, "active");
    await expect(activateOrder(h.db, out(), staffOf(other.org.id), m.order.id)).rejects.toThrow("Order not found");
    expect((await orderOf(m.order.id)).status).toBe("waitlisted");

    await activateOrder(h.db, out(), staffOf(m.org.id), m.order.id);
    expect((await orderOf(m.order.id)).status).toBe("active");
    expect((await deliveriesOf(m.order.id)).length).toBe(20);
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, m.order.id));
    expect(acts.filter((a) => a.type === "activated")).toHaveLength(1);
    expect(awarded).toContain(m.order.id);
    await expect(activateOrder(h.db, out(), staffOf(m.org.id), m.order.id)).rejects.toThrow(/Cannot activate an order that is active/);
    expect((await deliveriesOf(m.order.id)).length).toBe(20);
  });
});

describe("startMigrated / changeEatingDays", () => {
  async function migrated() {
    if (!(await h.db.select().from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.key, "5_day"))).length) {
      await h.db.insert(s.deliveryFrequencies).values({ key: "5_day", name: "5 day", daysPerWeek: 5 } as never);
    }
    const m = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ deploymentId: `wc-${m.order.id}`, eatingDays: ["mon", "wed", "fri"], startDate: "2030-01-07" } as never).where(eq(s.orders.id, m.order.id));
    return m;
  }

  it("starts the balance bounded to its count, only for a visible pending import, and counts the waiting ones", async () => {
    const m = await migrated();
    const staff = staffOf(m.org.id);
    expect(await countMigratedWaiting(h.db, [m.org.id])).toBe(1);
    expect(await countMigratedWaiting(h.db, [])).toBe(0);
    await expect(startMigrated(h.db, out(), staffOf((await seedOrder(h.db, "active")).org.id), m.order.id, "2030-01-07")).rejects.toThrow("Order not found");
    await expect(startMigrated(h.db, out(), staff, m.order.id, "2029-11-01")).rejects.toThrow(/today or a later date/);
    await startMigrated(h.db, out(), staff, m.order.id, "2030-01-07");
    const rows = await deliveriesOf(m.order.id);
    expect(units(rows)).toBe(20);
    expect((await orderOf(m.order.id)).status).toBe("active");
    await expect(startMigrated(h.db, out(), staff, m.order.id, "2030-01-07")).rejects.toThrow(/Only a pending plan/);
    expect(await countMigratedWaiting(h.db, [m.org.id])).toBe(0);
  });

  it("startAllMigrated starts what it can and reports the rest", async () => {
    const m = await migrated();
    const res = await startAllMigrated(h.db, out(), staffOf(m.org.id), "2030-01-07");
    expect(res).toEqual({ started: 1, failed: [] });
    expect((await startAllMigrated(h.db, out(), { userId: "x", visible: [] }, "2030-01-07"))).toEqual({ started: 0, failed: [] });
  });

  it("lays the untouched tiffins on the new eating days, keeping the count", async () => {
    const m = await migrated();
    const staff = staffOf(m.org.id);
    await startMigrated(h.db, out(), staff, m.order.id, "2030-01-07");
    const before = units(await deliveriesOf(m.order.id));
    await expect(changeEatingDays(h.db, out(), staffOf((await seedOrder(h.db, "active")).org.id), m.order.id, ["mon", "tue"])).rejects.toThrow("Order not found");
    await changeEatingDays(h.db, out(), staff, m.order.id, ["mon", "tue", "wed", "thu"]);
    const after = await deliveriesOf(m.order.id);
    expect(units(after)).toBe(before);
    expect((await orderOf(m.order.id)).eatingDays).toEqual(expect.arrayContaining(["mon", "tue", "wed", "thu"]));
    expect(after.some((r) => r.deliveryDate.slice(-2) && new Date(`${r.deliveryDate}T00:00:00Z`).getUTCDay() === 2)).toBe(true);
    const log = (await listOrderActivities(h.db, m.order.id, [m.org.id], { finance: true })).find((a) => a.note?.startsWith("Eating days changed"));
    expect(log).toBeTruthy();
    await expect(listOrderActivities(h.db, m.order.id, [], { finance: true })).rejects.toThrow("Order not found");
  });
});

describe("changeStartDate", () => {
  it("rebuilds the untouched rows from the new date in one batch and refuses once the customer touched them", async () => {
    const seeded = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }, { date: "2030-01-08", cutoffAt: FUTURE }]);
    const { order, org } = seeded;
    await h.db.update(s.orders).set({ startDate: "2030-01-07" }).where(eq(s.orders.id, order.id));
    const staff = staffOf(org.id);
    await expect(changeStartDate(h.db, out(), staffOf((await seedOrder(h.db, "active")).org.id), order.id, "2030-01-14")).rejects.toThrow("Order not found");
    await changeStartDate(h.db, out(), staff, order.id, "2030-01-14");
    const rows = await deliveriesOf(order.id);
    expect(rows).toHaveLength(20);
    expect(rows.map((r) => r.deliveryDate).sort()[0]).toBe("2030-01-14");
    expect((await orderOf(order.id)).startDate).toBe("2030-01-14");

    await h.db.insert(s.deliveryDishPicks).values({ deliveryId: rows[0]!.id, dishId: (await h.db.insert(s.dishes).values({ name: `D ${order.id}`, planId: order.planId } as never).returning())[0]!.id, quantity: 1, organizationId: org.id } as never);
    expect(await startChangeBlocker(h.db, order.id, "active", false, NOW_2029)).toMatch(/already changed/);
    await expect(changeStartDate(h.db, out(), staff, order.id, "2030-01-21")).rejects.toThrow(/already changed/);
    expect((await orderOf(order.id)).startDate).toBe("2030-01-14");
    expect(await startChangeBlocker(h.db, order.id, "active", false, Date.UTC(2030, 2, 1))).toBe(START_PAST_CUTOFF);
  });
});

describe("readOrder / cancelOrder", () => {
  it("reads and cancels only inside the actor's organizations, with one generic error", async () => {
    const m = await seedOrder(h.db, "active");
    const other = await seedOrder(h.db, "active");
    await expect(readOrder(h.db, m.order.id, [other.org.id])).rejects.toThrow("Order not found");
    await expect(readOrder(h.db, m.order.id, [])).rejects.toThrow("Order not found");
    expect((await readOrder(h.db, m.order.id, [m.org.id])).planKey).toBeTruthy();
    await expect(cancelOrder(h.db, staffOf(other.org.id), m.order.id)).rejects.toThrow("Order not found");
    expect((await orderOf(m.order.id)).status).toBe("active");
    await cancelOrder(h.db, staffOf(m.org.id), m.order.id);
    expect((await orderOf(m.order.id)).status).toBe("cancelled");
  });
});

describe("listCustomerOrderActivities", () => {
  it("lists only orders of the organizations the viewer may see", async () => {
    const m = await seedOrder(h.db, "active");
    await h.db.insert(s.orderActivities).values({ orderId: m.order.id, organizationId: m.org.id, type: "note", note: "hello" } as never);
    const rows = (v: Parameters<typeof listCustomerOrderActivities>[3]) => listCustomerOrderActivities(h.db, m.user.id, { finance: true }, v);
    expect((await rows("all")).map((r) => r.note)).toContain("hello");
    expect((await rows([m.org.id])).map((r) => r.note)).toContain("hello");
    expect(await rows(["org_other"])).toEqual([]);
    expect(await rows([])).toEqual([]);
  });
});

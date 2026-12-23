import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { repairMissingSchedules } from "../calendar/repair";
import { NOW_2029, seedHoliday, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const rows = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const make = async (patch: Partial<typeof s.orders.$inferInsert> = {}) => {
  const { order, org } = await seedOrder(h.db, "active");
  await h.db.update(s.orders).set({ startDate: "2029-12-03", updatedAt: NOW_2029 - 3_600_000, ...patch } as never).where(eq(s.orders.id, order.id));
  return { order, org };
};
const sweep = (extra: { graceMs?: number } = {}, deps = testDeps()) => repairMissingSchedules(h.db, deps, { now: NOW_2029, ...extra });

describe("repairMissingSchedules", () => {
  it("lays out an active order that has no delivery rows, then places its holidays; running again does nothing", async () => {
    const { order, org } = await make();
    await seedHoliday(h.db, org.id, "2029-12-05", "Snow day");
    const first = await sweep();
    expect(first.repaired).toContain(order.id);
    const got = await rows(order.id);
    expect(got.length).toBe(21); // 20 plan days + the closed day's extra
    expect(got.find((r) => r.deliveryDate === "2029-12-05")).toMatchObject({ status: "paused" });
    expect((await sweep()).repaired).not.toContain(order.id);
    expect(await rows(order.id)).toHaveLength(21);
  });

  it("leaves alone an order that has rows, one still inside the grace window, a pending one, and a plan that has ended", async () => {
    const fresh = await make({ updatedAt: NOW_2029 - 60_000 });
    const ended = await make({ startDate: "2029-06-04" });
    const pending = await make({ status: "pending" });
    const had = await make();
    await h.db.insert(s.deliveries).values({ orderId: had.order.id, organizationId: had.order.organizationId, deliveryDate: "2029-12-03", status: "scheduled", cutoffAt: 1, coversDates: ["2029-12-03"], tiffinUnits: 1 } as never);
    const res = await sweep();
    const mine = [fresh, ended, pending, had].map((x) => x.order.id);
    expect(res.repaired.filter((id) => mine.includes(id))).toEqual([]);
    for (const x of [fresh, ended, pending]) expect(await rows(x.order.id)).toHaveLength(0);
    expect(await rows(had.order.id)).toHaveLength(1);
  });

  it("one order that cannot be planned is reported and the rest are still repaired", async () => {
    const bad = await make({ updatedAt: NOW_2029 - 7_200_000 });
    const good = await make();
    const deps = testDeps();
    const res = await sweep({}, { ...deps, freq: async (o) => { if (o.id === bad.order.id) throw new Error("no frequency"); return deps.freq(o); } });
    expect(res.failed).toContainEqual({ orderId: bad.order.id, error: "no frequency" });
    expect(res.repaired).toContain(good.order.id);
    expect(await rows(bad.order.id)).toHaveLength(0);
  });
});

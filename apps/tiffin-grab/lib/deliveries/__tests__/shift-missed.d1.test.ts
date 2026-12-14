import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { Calendar } from "../calendar/calendar";
import type { CalendarDeps } from "../calendar/deps";
import { shiftMissedDeliveries } from "../calendar/shift-missed";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const NOW = Date.UTC(2026, 11, 24, 12); // Thu 2026-12-24
const deps = (o: { weekly?: boolean } = {}): CalendarDeps => ({
  settings: async () => ({ baseCutoffHour: 17, cutoffChanges: [], timezone: "UTC", weekly: null }),
  planDays: async () => new Set(["mon", "tue", "wed", "thu", "fri"]),
  isWeekly: async () => o.weekly ?? false,
  moveEnv: async () => ({ maxWeeksPerDelivery: null, listedDishes: async () => null }),
});

async function seed(rows: { date: string; covers?: string[] | null; status?: "scheduled" | "skipped" | "cancelled"; units?: number }[]) {
  const { order, org } = await seedOrder(h.db, "active");
  await h.db.insert(s.deliveries).values(rows.map((r) => ({
    orderId: order.id, organizationId: order.organizationId, deliveryDate: r.date, status: r.status ?? "scheduled", cutoffAt: NOW - 1000,
    coversDates: r.covers === undefined ? [r.date] : r.covers, tiffinUnits: r.units ?? 1,
  })) as never);
  return { order, org };
}
const all = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));

describe("shiftMissedDeliveries", () => {
  it("moves each past trip after the tail, one make-up per missed day, and a second run does nothing", async () => {
    const { order } = await seed([{ date: "2026-12-21" }, { date: "2026-12-22" }, { date: "2026-12-25" }]);
    const stops = await shiftMissedDeliveries(h.db, order.id, "usr_x", deps(), NOW);
    expect(stops).toHaveLength(2);
    const rows = await all(order.id);
    const by = (d: string) => rows.find((r) => r.deliveryDate === d)!;
    expect([by("2026-12-21").status, by("2026-12-22").status]).toEqual(["skipped", "skipped"]);
    expect(by("2026-12-28")).toMatchObject({ status: "scheduled", makeupForDeliveryId: by("2026-12-21").id, coversDates: ["2026-12-28"], tiffinUnits: 1 });
    expect(by("2026-12-29")).toMatchObject({ status: "scheduled", makeupForDeliveryId: by("2026-12-22").id, coversDates: ["2026-12-29"] });
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, order.id));
    expect(acts.map((a) => a.note).sort()).toEqual([
      "Missed 2026-12-21 while payment was unconfirmed; moved to 2026-12-28",
      "Missed 2026-12-22 while payment was unconfirmed; moved to 2026-12-29",
    ]);
    expect(await shiftMissedDeliveries(h.db, order.id, null, deps(), NOW)).toEqual([]);
    expect(await all(order.id)).toHaveLength(5);
  });

  it("skips a holiday when picking the target", async () => {
    const { order, org } = await seed([{ date: "2026-12-21" }, { date: "2026-12-25" }]);
    await h.db.insert(s.holidays).values({ organizationId: org.id, date: "2026-12-28", name: "Boxing Day observed" } as never);
    await shiftMissedDeliveries(h.db, order.id, null, deps(), NOW);
    expect((await all(order.id)).map((r) => r.deliveryDate).sort()).toEqual(["2026-12-21", "2026-12-25", "2026-12-29"]);
  });

  it("a weekly drop moves whole, its days keeping their offset", async () => {
    const { order } = await seed([{ date: "2026-12-21", covers: ["2026-12-21", "2026-12-22", "2026-12-23"], units: 3 }]);
    await shiftMissedDeliveries(h.db, order.id, null, deps({ weekly: true }), NOW);
    const moved = (await all(order.id)).find((r) => r.status === "scheduled")!;
    expect(moved.deliveryDate).toBe("2026-12-24");
    expect(moved.coversDates).toEqual(["2026-12-24", "2026-12-25", "2026-12-26"]);
    expect(moved.tiffinUnits).toBe(3);
  });

  it("two approvals at once move each trip exactly once", async () => {
    const { order } = await seed([{ date: "2026-12-21" }, { date: "2026-12-22" }, { date: "2026-12-25" }]);
    await Promise.all([shiftMissedDeliveries(h.db, order.id, null, deps(), NOW), shiftMissedDeliveries(h.db, order.id, null, deps(), NOW)]);
    const rows = await all(order.id);
    expect(rows.filter((r) => r.makeupForDeliveryId)).toHaveLength(2);
    expect(rows).toHaveLength(5);
  });

  it("writes nothing when a move is refused", async () => {
    const { order } = await seed([{ date: "2026-12-21" }, { date: "2026-12-22" }]);
    const bad = { ...deps(), planDays: async () => new Set<string>() };
    await expect(shiftMissedDeliveries(h.db, order.id, null, bad, NOW)).rejects.toThrow();
    expect((await all(order.id)).every((r) => r.status === "scheduled")).toBe(true);
  });

  it("memory mirrors what was written", async () => {
    const { order } = await seed([{ date: "2026-12-21" }, { date: "2026-12-25" }]);
    await shiftMissedDeliveries(h.db, order.id, null, deps(), NOW);
    const cal = (await Calendar.load(h.db, order.id))!;
    expect([...cal.deliveries.values()].filter((r) => r.makeupForDeliveryId)).toHaveLength(1);
  });
});

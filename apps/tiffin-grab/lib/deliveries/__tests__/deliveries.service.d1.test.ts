import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import {
  adminSetDeliveryStatus, assertMutable, cancelDeliveries, isAdminDeliveryStatus, isWeeklyOrder, listDeliveries, loadPlanDays, orderIdOfDelivery, skipDelivery,
} from "../deliveries.service.d1";
import { pauseDays } from "../pause-days.service.d1";
import { seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const NOW = Date.UTC(2029, 11, 21);
const FUTURE = Date.UTC(2030, 0, 5);
const deps = testDeps();
const row = async (id: string) => (await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, id)))[0]!;

describe("readers", () => {
  it("lists every row of the order, oldest first, only to a caller who can see its organization", async () => {
    const { order, org } = await seedRows(h.db, [{ date: "2030-01-08" }, { date: "2030-01-07", status: "cancelled" }]);
    expect((await listDeliveries(h.db, order.id, [org.id])).map((r) => r.deliveryDate)).toEqual(["2030-01-07", "2030-01-08"]);
    expect(await listDeliveries(h.db, order.id, "all")).toHaveLength(2);
    expect(await listDeliveries(h.db, order.id, [])).toEqual([]);
    expect(await listDeliveries(h.db, order.id, ["org_other"])).toEqual([]);
    expect(await listDeliveries(h.db, "nope", "all")).toEqual([]);
  });

  it("looks up a delivery's order, and small helpers behave", async () => {
    const { order, rows: [a] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    expect(await orderIdOfDelivery(h.db, a!.id, "all")).toBe(order.id);
    await expect(orderIdOfDelivery(h.db, "nope", "all")).rejects.toThrow(/Delivery not found/);
    expect(isAdminDeliveryStatus("delivered")).toBe(true);
    expect(isAdminDeliveryStatus("x")).toBe(false);
    expect(() => assertMutable({ cutoffAt: NOW - 1 }, NOW)).toThrow(/locked/);
    expect(() => assertMutable({ cutoffAt: NOW + 1 }, NOW)).not.toThrow();
    expect(await isWeeklyOrder(h.db, order.frequencyId)).toBe(false);
    expect(await loadPlanDays(h.db, order)).toBeInstanceOf(Set);
  });
});

describe("writers through the service entry point", () => {
  it("skip holds a scheduled day; cancel closes everything still open", async () => {
    const { order, rows: [a, b] } = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }, { date: "2030-01-08", cutoffAt: FUTURE }]);
    expect((await skipDelivery(h.db, a!.id, "usr_x", {}, NOW)).missedDates).toEqual(["2030-01-07"]);
    expect((await row(a!.id)).status).toBe("skipped");
    await cancelDeliveries(h.db, order.id, NOW);
    expect((await row(b!.id)).status).toBe("cancelled");
    expect((await row(a!.id)).status).toBe("skipped");
  });

  it("the admin override flips a day to on hold, and a paused day before cutoff is resumed through the pause code", async () => {
    const { order, rows: [a, b] } = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }, { date: "2030-01-08", cutoffAt: FUTURE }]);
    const held = await adminSetDeliveryStatus(h.db, a!.id, "not_delivered", "usr_x", "all", deps, NOW);
    expect(held.resumed).toBeNull();
    expect((await row(a!.id)).status).toBe("skipped");
    await pauseDays(h.db, order.id, ["2030-01-08"], null, deps, NOW);
    expect((await row(b!.id)).status).toBe("paused");
    const back = await adminSetDeliveryStatus(h.db, b!.id, "upcoming", "usr_x", "all", deps, NOW);
    expect(back.resumed?.restoreDates).toEqual(["2030-01-08"]);
    expect((await row(b!.id)).status).toBe("scheduled");
    await expect(adminSetDeliveryStatus(h.db, "nope", "upcoming", null, "all", deps, NOW)).rejects.toThrow(/Delivery not found/);
  });

  it("a delivery of an organization the caller cannot see reads as not found and is left untouched", async () => {
    const { org, rows: [a] } = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }]);
    for (const visible of [[], ["org_other"]]) {
      await expect(orderIdOfDelivery(h.db, a!.id, visible)).rejects.toThrow(/Delivery not found/);
      await expect(adminSetDeliveryStatus(h.db, a!.id, "not_delivered", "usr_x", visible, deps, NOW)).rejects.toThrow(/Delivery not found/);
    }
    expect((await row(a!.id)).status).toBe("scheduled");
    await adminSetDeliveryStatus(h.db, a!.id, "not_delivered", "usr_x", [org.id], deps, NOW);
    expect((await row(a!.id)).status).toBe("skipped");
  });
});

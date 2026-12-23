import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { countMissedDeliveries, listMissedDeliveries, moveMissedDelivery, reconcileMissedDeliveries } from "../missed-deliveries.service.d1";
import { seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

// Today is Wed 2030-01-09 (UTC): Mon 7 and Tue 8 are past.
const NOW = Date.UTC(2030, 0, 9, 12);
const mine = <T extends { orderPublicId: string }>(rows: T[], orderId: string) => rows.filter((r) => r.orderPublicId === orderId);

describe("missed deliveries list", () => {
  it("lists a past scheduled day nobody confirmed, scoped to the visible organizations, and counts it", async () => {
    const { order, org, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-09" }, { date: "2030-01-11" }]);
    const own = mine(await listMissedDeliveries(h.db, [org.id], NOW), order.id);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ deliveryPublicId: mon!.id, deliveryDate: "2030-01-07", kind: "not_sent", planName: "Plan" });
    expect(mine(await listMissedDeliveries(h.db, "all", NOW), order.id)).toHaveLength(1);
    expect(await listMissedDeliveries(h.db, [], NOW)).toEqual([]);
    expect(await countMissedDeliveries(h.db, [], NOW)).toBe(0);
    expect(mine(await listMissedDeliveries(h.db, ["org_other"], NOW), order.id)).toEqual([]);
    expect(await countMissedDeliveries(h.db, [org.id], NOW)).toBe(1);
  });

  it("drops confirmed, merged, compensated, cancelled-plan and empty days; a synced stop reads as no confirmation", async () => {
    const { order, org, rows } = await seedRows(h.db, [{ date: "2030-01-01" }, { date: "2030-01-02" }, { date: "2030-01-03" }, { date: "2030-01-04" }, { date: "2030-01-05" }, { date: "2030-01-06", units: 0 }]);
    const [ok, merged, paid, , synced] = rows;
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "success" }).where(eq(s.deliveries.id, ok!.id));
    await h.db.update(s.deliveries).set({ mergedIntoDeliveryId: ok!.id }).where(eq(s.deliveries.id, merged!.id));
    await h.db.insert(s.deliveries).values({ orderId: order.id, organizationId: org.id, deliveryDate: "2030-01-20", cutoffAt: 1, status: "scheduled", complimentaryForDeliveryId: paid!.id } as never);
    await h.db.update(s.deliveries).set({ routeSyncedAt: NOW - 1000 }).where(eq(s.deliveries.id, synced!.id));
    const list = mine(await listMissedDeliveries(h.db, [org.id], NOW), order.id);
    expect(list.map((r) => [r.deliveryDate, r.kind])).toEqual([["2030-01-05", "no_confirmation"], ["2030-01-04", "not_sent"]]);
    await h.db.update(s.orders).set({ status: "cancelled" }).where(eq(s.orders.id, order.id));
    expect(mine(await listMissedDeliveries(h.db, [org.id], NOW), order.id)).toEqual([]);
  });
});

describe("reconcile", () => {
  it("does nothing when OptimoRoute is not installed, and counts confirmed and failed stops per day", async () => {
    const { order, org, rows: [a, b] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    const off = await reconcileMissedDeliveries(h.db, [org.id], null, { isInstalled: async () => false, pullCompletions: async () => { throw new Error("no"); } }, NOW);
    expect(off).toMatchObject({ days: 0, stillMissed: 2 });
    const pulled: string[] = [];
    const res = await reconcileMissedDeliveries(h.db, [org.id], "usr_x", {
      isInstalled: async () => true,
      pullCompletions: async (date) => { pulled.push(date); return { outcomes: [{ deliveryPublicId: date === "2030-01-07" ? a!.id : b!.id, action: date === "2030-01-07" ? "confirmed" : "skipped" }, { deliveryPublicId: "other", action: "confirmed" }] }; },
    }, NOW);
    expect(pulled).toEqual(["2030-01-07", "2030-01-08"]);
    expect(res).toMatchObject({ days: 2, delivered: 1, notDelivered: 1 });
    expect(order.id).toBeTruthy();
  });
});

describe("moveMissedDelivery", () => {
  const seed = () => seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-09" }, { date: "2030-01-11" }], Date.UTC(2030, 0, 20));
  const status = async (id: string) => (await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, id)))[0]!.status;

  it("holds the missed day with a note, then moves its tiffin to the chosen day", async () => {
    const { org, rows: [mon] } = await seed();
    const res = await moveMissedDelivery(h.db, mon!.id, "2030-01-11", "usr_x", [org.id], testDeps(), NOW);
    expect(res.carriedOn).toBe("2030-01-11");
    expect(await status(mon!.id)).toBe("skipped");
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.deliveryId, mon!.id));
    expect(acts.some((a) => a.type === "skipped" && a.note === "Missed 2030-01-07: not delivered, moving to 2030-01-11")).toBe(true);
  });

  it("puts the day back to missed, with no stray note, when the move is refused", async () => {
    const { org, rows: [mon] } = await seed();
    await expect(moveMissedDelivery(h.db, mon!.id, "2030-01-04", "usr_x", [org.id], testDeps(), NOW)).rejects.toThrow();
    expect(await status(mon!.id)).toBe("scheduled");
    expect(await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.deliveryId, mon!.id))).toEqual([]);
  });

  it("fails closed: an organization the actor cannot see, or no organization, is told the day is not missed", async () => {
    const { rows: [mon] } = await seed();
    for (const visible of [["org_other"], []] as string[][]) {
      await expect(moveMissedDelivery(h.db, mon!.id, "2030-01-11", "usr_x", visible, testDeps(), NOW)).rejects.toThrow(/no longer missed/);
    }
    expect(await status(mon!.id)).toBe("scheduled");
  });

  it("refuses a day that is not missed (today, confirmed) and writes nothing", async () => {
    const { org, rows: [, wed] } = await seed();
    await expect(moveMissedDelivery(h.db, wed!.id, "2030-01-11", "usr_x", [org.id], testDeps(), NOW)).rejects.toThrow(/no longer missed/);
    expect(await status(wed!.id)).toBe("scheduled");
    await expect(moveMissedDelivery(h.db, "nope", "2030-01-11", "usr_x", "all", testDeps(), NOW)).rejects.toThrow(/no longer missed/);
  });
});

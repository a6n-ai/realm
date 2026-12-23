import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { rescheduleDelivery } from "../calendar/reschedule";
import { NOW_2029, seedTrips, testDeps, trimTo } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const move = (id: string, to: string, src: string | null = null, count = 1, deps = testDeps()) =>
  rescheduleDelivery(h.db, id, to, "usr_x", deps, { sourceEatDate: src, count, now: NOW_2029 });
const row = async (id: string) => (await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, id)))[0];
const rowOn = async (orderId: string, date: string) => (await h.db.select().from(s.deliveries).where(and(eq(s.deliveries.orderId, orderId), eq(s.deliveries.deliveryDate, date))))[0];
const movesFrom = async (id: string) => (await h.db.select().from(s.deliveryMoves).where(eq(s.deliveryMoves.fromDeliveryId, id))).map((m) => [m.fromEatDate, m.toEatDate, m.toDeliveryId] as const);

describe("rescheduleDelivery on the calendar", () => {
  it("moves only Mon's tiffin onto Wed: it becomes a second Wed tiffin, Tue stays on Monday", async () => {
    const { mon, wed } = await seedTrips(h.db);
    await trimTo(h.db, wed.id, ["2030-01-09"]);
    await h.db.insert(s.deliveryCategorySwaps).values([
      { deliveryId: mon.id, fromCategory: "sabzi", toCategory: "dal", qtyFrom: 1, qtyTo: 1 },
      { deliveryId: mon.id, fromCategory: "roti", toCategory: "rice", qtyFrom: 1, qtyTo: 1, forDate: "2030-01-08" },
    ] as never);
    const res = await move(mon.id, "2030-01-09");
    expect(res.merged).toBe(true);
    const target = await row(wed.id);
    expect([target!.tiffinUnits, target!.coversDates]).toEqual([2, ["2030-01-09"]]);
    expect(await h.db.select().from(s.deliveryCategorySwaps).where(eq(s.deliveryCategorySwaps.deliveryId, wed.id))).toEqual([]);
    const src = await row(mon.id);
    expect([src!.status, src!.coversDates, src!.tiffinUnits, src!.mergedIntoDeliveryId]).toEqual(["scheduled", ["2030-01-08"], 1, null]);
    const srcSwaps = await h.db.select().from(s.deliveryCategorySwaps).where(eq(s.deliveryCategorySwaps.deliveryId, mon.id));
    expect(srcSwaps.map((x) => [x.fromCategory, x.forDate])).toEqual([["roti", "2030-01-08"]]);
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.deliveryId, mon.id));
    expect(acts.some((x) => x.note === "Moved 2030-01-07's tiffin to 2030-01-09 (merged)")).toBe(true);
  });

  it("rejects a move that would push a delivery past 3 tiffins, and writes nothing", async () => {
    const { mon } = await seedTrips(h.db);
    await expect(move(mon.id, "2030-01-11")).rejects.toThrow(/at most 3/);
    expect((await row(mon.id))!.coversDates).toEqual(["2030-01-07", "2030-01-08"]);
  });

  it("the app's per-delivery cap applies: a bigger setting lets a fourth tiffin join, a count above it is refused", async () => {
    const { mon, fri } = await seedTrips(h.db);
    await expect(move(mon.id, "2030-01-11", null, 1, testDeps({ moveLimits: { maxTiffinsPerTrip: 3, moveWindowDays: 30 } }))).rejects.toThrow(/at most 3/);
    await move(mon.id, "2030-01-11", null, 1, testDeps({ moveLimits: { maxTiffinsPerTrip: 4, moveWindowDays: 30 } }));
    expect((await row(fri.id))!.tiffinUnits).toBe(4);
    await expect(move(mon.id, "2030-01-14", null, 4, testDeps({ moveLimits: { maxTiffinsPerTrip: 3, moveWindowDays: 30 } }))).rejects.toThrow(/how many tiffins/);
  });

  it("refuses a day past the move window, the same limit the picker stops at", async () => {
    const { mon } = await seedTrips(h.db);
    const deps = testDeps({ moveLimits: { maxTiffinsPerTrip: 3, moveWindowDays: 7 } });
    await expect(move(mon.id, "2030-01-21", null, 1, deps)).rejects.toThrow(/can be moved up to/); // last delivery Fri 11th + 7 = Fri 18th
    expect((await row(mon.id))!.coversDates).toEqual(["2030-01-07", "2030-01-08"]);
    await move(mon.id, "2030-01-18", null, 1, deps);
    expect((await rowOn(mon.orderId, "2030-01-18"))!.status).toBe("scheduled");
  });

  it("the window counts without the trip that is moving, so the last trip cannot walk the plan end out a window at a time", async () => {
    const { fri } = await seedTrips(h.db);
    const deps = testDeps({ moveLimits: { maxTiffinsPerTrip: 3, moveWindowDays: 7 } });
    await expect(move(fri.id, "2030-01-17", null, 1, deps)).rejects.toThrow(/can be moved up to/); // from the Wed 9th trip + 7 = Wed 16th
    await move(fri.id, "2030-01-16", null, 1, deps);
    expect((await rowOn(fri.orderId, "2030-01-16"))!.status).toBe("scheduled");
  });

  it("moving a tiffin onto a day already eaten records an extra and caps that day at 2", async () => {
    const { mon, wed } = await seedTrips(h.db);
    await trimTo(h.db, wed.id, ["2030-01-09"]);
    await trimTo(h.db, mon.id, ["2030-01-07"]);
    await move(mon.id, "2030-01-09");
    const target = await row(wed.id);
    expect([target!.tiffinUnits, target!.coversDates]).toEqual([2, ["2030-01-09"]]);
    const extras = await h.db.select().from(s.deliveryExtraTiffins).where(eq(s.deliveryExtraTiffins.deliveryId, wed.id));
    expect(extras.map((e) => e.eatDate)).toEqual(["2030-01-09"]);
  });

  it("a tiffin moved onto Wed moves again: one ledger row follows it", async () => {
    const { order, mon, wed } = await seedTrips(h.db);
    await trimTo(h.db, wed.id, ["2030-01-09"]);
    await move(mon.id, "2030-01-09");
    await move(wed.id, "2030-01-14"); // Wed's own tiffin
    await move(wed.id, "2030-01-16"); // Mon's tiffin, moving a second time
    const landed = (await rowOn(order.id, "2030-01-16"))!;
    expect([landed.status, landed.coversDates, landed.tiffinUnits]).toEqual(["scheduled", ["2030-01-16"], 1]);
    expect(await movesFrom(mon.id)).toEqual([["2030-01-07", "2030-01-16", landed.id]]);
  });

  it("a make-up moves again by changing date: no second row, and its original still points at it", async () => {
    const { order, mon } = await seedTrips(h.db);
    await trimTo(h.db, mon.id, ["2030-01-07"]);
    await move(mon.id, "2030-01-14");
    const [makeup] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.makeupForDeliveryId, mon.id));
    await move(makeup!.id, "2030-01-16");
    await move(makeup!.id, "2030-01-18");
    expect(await rowOn(order.id, "2030-01-14")).toBeUndefined();
    expect(await rowOn(order.id, "2030-01-16")).toBeUndefined();
    const m = await row(makeup!.id);
    expect([m!.deliveryDate, m!.coversDates, m!.tiffinUnits, m!.makeupForDeliveryId]).toEqual(["2030-01-18", ["2030-01-18"], 1, mon.id]);
    expect(await movesFrom(mon.id)).toEqual([["2030-01-07", "2030-01-18", makeup!.id]]);
  });

  it("a make-up merging onto a scheduled trip disappears, and its original stays settled on that trip", async () => {
    const { mon, wed } = await seedTrips(h.db);
    await trimTo(h.db, mon.id, ["2030-01-07"]);
    await move(mon.id, "2030-01-14");
    const [makeup] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.makeupForDeliveryId, mon.id));
    const res = await move(makeup!.id, "2030-01-09"); // Wed already carries Wed+Thu
    expect(res.merged).toBe(true);
    expect(await row(makeup!.id)).toBeUndefined();
    const m = await row(mon.id);
    expect([m!.status, m!.mergedIntoDeliveryId]).toEqual(["skipped", wed.id]);
    expect((await row(wed.id))!.tiffinUnits).toBe(3);
    expect(await movesFrom(mon.id)).toEqual([["2030-01-07", "2030-01-09", wed.id]]);
  });

  it("a day holding two tiffins can send both at once, or neither", async () => {
    const { order, mon, wed } = await seedTrips(h.db);
    await trimTo(h.db, wed.id, ["2030-01-09"]);
    await move(mon.id, "2030-01-09"); // Wed now holds its own + Mon's
    await expect(move(wed.id, "2030-01-16", "2030-01-09", 3)).rejects.toBeInstanceOf(ValidationError);
    expect((await rowOn(order.id, "2030-01-09"))!.tiffinUnits).toBe(2);

    await move(wed.id, "2030-01-16", "2030-01-09", 2);
    const landed = (await rowOn(order.id, "2030-01-16"))!;
    expect([landed.coversDates, landed.tiffinUnits]).toEqual([["2030-01-16"], 2]);
    const w = await row(wed.id);
    expect([w!.status, w!.mergedIntoDeliveryId]).toEqual(["skipped", landed.id]);
    expect(await movesFrom(mon.id)).toEqual([["2030-01-07", "2030-01-16", landed.id]]);
  });

  it("moving a tiffin back to its own day undoes the move", async () => {
    const { order, mon } = await seedTrips(h.db);
    await trimTo(h.db, mon.id, ["2030-01-07"]);
    await move(mon.id, "2030-01-14");
    const [makeup] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.makeupForDeliveryId, mon.id));
    await move(makeup!.id, "2030-01-07");
    const m = await row(mon.id);
    expect([m!.status, m!.coversDates, m!.tiffinUnits, m!.mergedIntoDeliveryId]).toEqual(["scheduled", ["2030-01-07"], 1, null]);
    expect(await rowOn(order.id, "2030-01-14")).toBeUndefined();
    expect(await movesFrom(mon.id)).toEqual([]);
  });

  it("onto an open day, only the one tiffin travels, as the picked day's tiffin", async () => {
    const { order, mon } = await seedTrips(h.db);
    const res = await move(mon.id, "2030-01-14");
    expect(res.merged).toBe(false);
    const landed = (await rowOn(order.id, "2030-01-14"))!;
    expect([landed.coversDates, landed.tiffinUnits, landed.makeupForDeliveryId]).toEqual([["2030-01-14"], 1, null]);
    const src = await row(mon.id);
    expect([src!.status, src!.coversDates]).toEqual(["scheduled", ["2030-01-08"]]);
  });

  it("rejects moving a tiffin onto its own day", async () => {
    const { mon } = await seedTrips(h.db);
    await expect(move(mon.id, "2030-01-07")).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses a day another plan of the customer delivers on", async () => {
    const { mon } = await seedTrips(h.db);
    await expect(move(mon.id, "2030-01-14", null, 1, testDeps({ otherOn: { "2030-01-14": "2026-01-01" } }))).rejects.toThrow(/earlier plan/);
  });

  it("refuses a closed day (holiday) without writing", async () => {
    const { mon, org } = await seedTrips(h.db);
    await h.db.insert(s.holidays).values({ organizationId: org.id, date: "2030-01-14", name: "Closed" } as never);
    await expect(move(mon.id, "2030-01-14")).rejects.toThrow(/Kitchen is closed/);
    expect((await row(mon.id))!.coversDates).toEqual(["2030-01-07", "2030-01-08"]);
  });

  it("a lapsed pause becomes a hold before the move reads it", async () => {
    const { order, mon } = await seedTrips(h.db);
    await h.db.update(s.deliveries).set({ status: "paused", cutoffAt: NOW_2029 - 1000, coversDates: ["2030-01-07"], tiffinUnits: 1 }).where(eq(s.deliveries.id, mon.id));
    await expect(move(mon.id, "2030-01-14")).rejects.toThrow(/on hold|reconciled|Cannot/i);
    void order;
  });

  it("two moves of the same tiffin at once: the second sees the first", async () => {
    const { order, mon } = await seedTrips(h.db);
    await trimTo(h.db, mon.id, ["2030-01-07"]);
    const out = await Promise.allSettled([move(mon.id, "2030-01-14"), move(mon.id, "2030-01-15")]);
    expect(out.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(await rowOn(order.id, "2030-01-14") ?? await rowOn(order.id, "2030-01-15")).toBeTruthy();
  });
});

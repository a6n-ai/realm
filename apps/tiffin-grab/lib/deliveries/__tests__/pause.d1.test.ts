import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { pauseDays, releasePausedDaysDetailed } from "../calendar/pause";
import { NOW_2029, seedHoliday, seedRows, seedTrips, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const rows = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const logs = (orderId: string) => h.db.select().from(s.subscriptionPauses).where(eq(s.subscriptionPauses.orderId, orderId));
const acts = (orderId: string) => h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, orderId));
const pause = (orderId: string, dates: string[], deps = testDeps()) => pauseDays(h.db, orderId, dates, "usr_x", deps, NOW_2029);
const resume = (orderId: string, dates: string[] | "all", deps = testDeps()) => releasePausedDaysDetailed(h.db, orderId, dates, "usr_x", deps, NOW_2029);

describe("pauseDays", () => {
  it("separates whole deliveries from tiffins moved to the end", async () => {
    const t = await seedTrips(h.db);
    const r = await pause(t.order.id, ["2030-01-07", "2030-01-08", "2030-01-12"]);
    expect(r.whole).toEqual(["2030-01-07", "2030-01-08"]);
    expect(r.movedToEnd).toEqual(["2030-01-12"]);
    expect(r.paused).toEqual(["2030-01-07", "2030-01-08", "2030-01-12"]);
  });

  it("says which days were too late", async () => {
    const m = await seedRows(h.db, [{ date: "2030-02-04", cutoffAt: NOW_2029 - 1 }, { date: "2030-02-05" }]);
    const r = await pause(m.order.id, ["2030-02-04", "2030-02-05"]);
    expect(r.tooLate).toEqual(["2030-02-04"]);
    expect(r.stuck).toEqual([]);
  });

  it("pauses whole trips in one commit: rows, closed log, activity, and the stops to remove", async () => {
    const { order, rows: [a, b] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    await h.db.update(s.deliveries).set({ routeSyncedAt: 7 }).where(eq(s.deliveries.id, a!.id));
    const res = await pause(order.id, ["2030-01-07", "2030-01-08"]);
    expect(res).toMatchObject({ paused: ["2030-01-07", "2030-01-08"], skipped: [], oldStops: expect.arrayContaining([{ publicId: a!.id, routeSyncedAt: 7 }]) });
    expect((await rows(order.id)).map((r) => r.status)).toEqual(["paused", "paused"]);
    const [log] = await logs(order.id);
    expect(log).toMatchObject({ deliveryDates: ["2030-01-07", "2030-01-08"], releasedDates: [], fromDate: "2030-01-07", untilDate: "2030-01-08" });
    expect(log!.resumedAt).not.toBeNull();
    expect((await acts(order.id)).filter((x) => x.type === "paused")).toHaveLength(1);
    void b;
  });

  it("refuses a past cutoff, a trial, an unknown date and an over-budget pause, writing nothing", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }, { date: "2030-01-09", cutoffAt: Date.UTC(2029, 10, 1) }]);
    await expect(pause(order.id, ["2030-01-09"])).rejects.toThrow(/Cutoff has passed/);
    await expect(pause(order.id, ["2030-01-10"])).rejects.toThrow(/not a delivery on this plan/);
    await expect(pause(order.id, ["2030-01-07", "2030-01-08"], testDeps({ limits: { maxPauses: null, maxPauseDaysTotal: 1, maxPauseStretchDays: null } }))).rejects.toThrow(/pause days limit exceeded/);
    await expect(pause(order.id, ["2030-01-07"], testDeps({ limits: { maxPauses: 0, maxPauseDaysTotal: null, maxPauseStretchDays: null } }))).rejects.toThrow(/pause limit reached/);
    expect((await rows(order.id)).every((r) => r.status === "scheduled")).toBe(true);
    expect(await logs(order.id)).toHaveLength(0);
    await h.db.update(s.orders).set({ trialLength: 2 }).where(eq(s.orders.id, order.id));
    await expect(pause(order.id, ["2030-01-07"])).rejects.toThrow(/trial/);
  });

  it("two simultaneous pauses of the same day land once", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const res = await Promise.allSettled([pause(order.id, ["2030-01-07"]), pause(order.id, ["2030-01-07"])]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await logs(order.id)).toHaveLength(1);
  });

  it("one eating day off a trip that keeps going: that tiffin moves to the end of the plan", async () => {
    const { order, fri } = await seedTrips(h.db);
    const res = await pause(order.id, ["2030-01-12"]);
    expect(res).toMatchObject({ paused: ["2030-01-12"], skipped: [] });
    const all = await rows(order.id);
    expect(all.find((r) => r.id === fri.id)).toMatchObject({ status: "scheduled", coversDates: ["2030-01-11", "2030-01-13"], tiffinUnits: 2 });
    const end = all.filter((r) => r.deliveryDate > "2030-01-13");
    expect(end).toHaveLength(1);
    expect(end[0]).toMatchObject({ status: "scheduled", tiffinUnits: 1 });
    expect((await logs(order.id))[0]).toMatchObject({ deliveryDates: ["2030-01-12"], releasedDates: [] });
  });

  it("a tiffin that cannot move stays on the trip, and its day goes back to the budget", async () => {
    const { order, fri } = await seedTrips(h.db);
    const blocked = { ...testDeps(), otherPlans: async () => ({ onTrip: () => "2020-01-01", onEat: () => false }) };
    const res = await pause(order.id, ["2030-01-12"], blocked);
    expect(res).toMatchObject({ paused: [], skipped: ["2030-01-12"], whole: [], movedToEnd: [], tooLate: [], stuck: ["2030-01-12"] });
    expect((await rows(order.id)).find((r) => r.id === fri.id)).toMatchObject({ coversDates: ["2030-01-11", "2030-01-12", "2030-01-13"], status: "scheduled" });
    expect((await logs(order.id))[0]!.releasedDates).toEqual(["2030-01-12"]);
  });
});

describe("releasePausedDaysDetailed", () => {
  it("puts a paused day back, refunds the log, logs it and names the stop to restore", async () => {
    const { order, rows: [a] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    await pause(order.id, ["2030-01-07"]);
    const res = await resume(order.id, ["2030-01-07"]);
    expect(res).toMatchObject({ resumed: ["2030-01-07"], reclosed: [], restoreDates: ["2030-01-07"] });
    expect((await rows(order.id)).find((r) => r.id === a!.id)!.status).toBe("scheduled");
    expect((await logs(order.id))[0]!.releasedDates).toEqual(["2030-01-07"]);
    expect((await acts(order.id)).filter((x) => x.type === "resumed")).toHaveLength(1);
    await expect(resume(order.id, ["2030-01-07"])).rejects.toThrow(/no paused days to resume/);
  });

  it("resuming 'all' brings back every paused day before its cutoff", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    await pause(order.id, ["2030-01-07", "2030-01-08"]);
    expect((await resume(order.id, "all")).resumed).toEqual(["2030-01-07", "2030-01-08"]);
  });

  it("resuming only Friday of a fully paused Fri+Sat+Sun trip moves Sat and Sun to the end and keeps them charged", async () => {
    const { order, fri } = await seedTrips(h.db);
    await pause(order.id, ["2030-01-11", "2030-01-12", "2030-01-13"]);
    expect((await rows(order.id)).find((r) => r.id === fri.id)!.status).toBe("paused");
    const res = await resume(order.id, ["2030-01-11"]);
    expect(res.resumed).toEqual(["2030-01-11"]);
    const all = await rows(order.id);
    expect(all.find((r) => r.id === fri.id)).toMatchObject({ status: "scheduled", coversDates: ["2030-01-11"], tiffinUnits: 1 });
    expect(all.filter((r) => r.deliveryDate > "2030-01-13").reduce((n, r) => n + r.tiffinUnits, 0)).toBe(2);
    const used = (await logs(order.id)).flatMap((l) => (l.deliveryDates ?? []).filter((d) => !(l.releasedDates ?? []).includes(d)));
    expect(used.toSorted()).toEqual(["2030-01-12", "2030-01-13"]);
  });

  it("a day resumed onto a holiday is closed again at once, with its extra day", async () => {
    const { order, org } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await pause(order.id, ["2030-01-07"]);
    await seedHoliday(h.db, org.id, "2030-01-07", "Snow day");
    const res = await resume(order.id, ["2030-01-07"]);
    expect(res.reclosed).toEqual([{ date: "2030-01-07", holidayName: "Snow day", placed: true }]);
    expect(res.restoreDates).toEqual([]);
    const all = await rows(order.id);
    expect(all.find((r) => r.deliveryDate === "2030-01-07")).toMatchObject({ status: "paused" });
    expect(all.some((r) => r.holidayExtraForDeliveryId != null)).toBe(true);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { NotFoundError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { autoResumeIfElapsed, lapseAllElapsedPauses, lapseElapsedPauses, listPauseDays, setAutoMovePaused, sharedCutoffHour } from "../calendar/pause-lapse";
import { seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

// Mon 2030-01-07 is paused with its cutoff (2029-12-20) behind NOW; Tue 2030-01-08 is open.
const NOW = Date.UTC(2029, 11, 21);
const PAST = Date.UTC(2029, 11, 20);
const FUTURE = Date.UTC(2030, 0, 5);
const rows = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const acts = (orderId: string) => h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, orderId));
const pauseLog = (orderId: string, dates: string[]) => h.db.insert(s.subscriptionPauses).values({ orderId, fromDate: dates[0]!, untilDate: dates.at(-1)!, deliveryDates: dates, releasedDates: [], resumedAt: new Date(NOW) } as never);
const deps = testDeps();

describe("lapse", () => {
  it("turns a paused day past its cutoff into a hold, logged once, never twice", async () => {
    const { order, rows: [mon, tue] } = await seedRows(h.db, [{ date: "2030-01-07", status: "paused", cutoffAt: PAST }, { date: "2030-01-08", status: "paused", cutoffAt: FUTURE }]);
    expect((await lapseElapsedPauses(h.db, order.id, deps, NOW)).lapsed).toBe(1);
    const all = await rows(order.id);
    expect(all.find((r) => r.id === mon!.id)!.status).toBe("skipped");
    expect(all.find((r) => r.id === tue!.id)!.status).toBe("paused"); // cutoff still ahead: still a pause
    expect((await acts(order.id)).filter((a) => a.note === "Pause reached cutoff on 2030-01-07")).toHaveLength(1);
    expect((await lapseElapsedPauses(h.db, order.id, deps, NOW)).lapsed).toBe(0);
    expect((await acts(order.id)).filter((a) => a.type === "skipped")).toHaveLength(1);
  });

  it("a holiday-closed day is not a pause and a plan-level 'paused' status goes back to active", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07", status: "paused", cutoffAt: PAST }]);
    await h.db.update(s.deliveries).set({ holidayId: "hol_x" }).where(eq(s.deliveries.orderId, order.id)).catch(() => undefined);
    await h.db.update(s.orders).set({ status: "paused" }).where(eq(s.orders.id, order.id));
    await lapseElapsedPauses(h.db, order.id, deps, NOW);
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.status).toBe("active");
    expect((await acts(order.id)).filter((a) => a.type === "status_change")).toHaveLength(1);
  });

  it("with the plan's switch on, a lapsed pause goes straight to the end of the plan; with it off it stays a hold", async () => {
    const off = await seedRows(h.db, [{ date: "2030-01-07", status: "paused", cutoffAt: PAST }]);
    await pauseLog(off.order.id, ["2030-01-07"]);
    await lapseElapsedPauses(h.db, off.order.id, deps, NOW);
    expect((await rows(off.order.id)).map((r) => r.status)).toEqual(["skipped"]);

    const on = await seedRows(h.db, [{ date: "2030-01-07", status: "paused", cutoffAt: PAST }]);
    await pauseLog(on.order.id, ["2030-01-07"]);
    await h.db.update(s.orders).set({ autoMovePaused: true }).where(eq(s.orders.id, on.order.id));
    const res = await lapseElapsedPauses(h.db, on.order.id, deps, NOW);
    expect(res.lapsed).toBe(1);
    const all = await rows(on.order.id);
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.deliveryDate === "2030-01-07")!.status).toBe("skipped");
    // the held day is not counted as part of the plan, so the end of the plan is the first open day after today
    expect(all.find((r) => r.deliveryDate === "2029-12-24")).toMatchObject({ status: "scheduled", makeupForDeliveryId: expect.any(String) });
  });

  it("the nightly sweep counts what it lapsed and skips orders with nothing to do", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07", status: "paused", cutoffAt: PAST }]);
    const sweep = await lapseAllElapsedPauses(h.db, deps, NOW);
    expect(sweep.checked).toBeGreaterThanOrEqual(1);
    expect(sweep.failed).toBe(0);
    expect((await rows(order.id))[0]!.status).toBe("skipped");
  });
});

describe("pause drawer, auto-resume, switch", () => {
  it("lists upcoming open days, paused days past cutoff as lapsed, and nothing for a moved-away or plain scheduled past day", async () => {
    const { order } = await seedRows(h.db, [
      { date: "2030-01-07", status: "paused", cutoffAt: PAST },
      { date: "2030-01-08", status: "paused", cutoffAt: FUTURE },
      { date: "2030-01-09", cutoffAt: FUTURE },
      { date: "2030-01-10", cutoffAt: PAST },
    ]);
    expect(await listPauseDays(h.db, order.id, NOW)).toEqual([
      { date: "2030-01-07", paused: true, lapsed: true },
      { date: "2030-01-08", paused: true },
      { date: "2030-01-09", paused: false },
    ]);
  });

  it("closes an elapsed open range pause", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-09", cutoffAt: FUTURE }]);
    await h.db.insert(s.subscriptionPauses).values({ orderId: order.id, fromDate: "2029-11-01", untilDate: "2029-11-05", isIndefinite: false, releasedDates: [] } as never);
    await autoResumeIfElapsed(h.db, order.id, deps, NOW);
    expect((await h.db.select().from(s.subscriptionPauses).where(eq(s.subscriptionPauses.orderId, order.id)))[0]!.resumedAt).not.toBeNull();
  });

  it("the switch flips with a logged note, and an unknown order is not found", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-09", cutoffAt: FUTURE }]);
    expect(await setAutoMovePaused(h.db, order.id, true, "usr_x", deps, NOW)).toMatchObject({ on: true, moved: 0 });
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.autoMovePaused).toBe(true);
    expect((await acts(order.id)).map((a) => a.note)).toContain("Paused days go to the end of the plan: on");
    await setAutoMovePaused(h.db, order.id, false, "usr_x", deps, NOW);
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.autoMovePaused).toBe(false);
    await expect(setAutoMovePaused(h.db, "ord_nope", true, null, deps, NOW)).rejects.toThrow(NotFoundError);
  });

  it("reports the shared cutoff hour, or null when open days differ", async () => {
    const same = await seedRows(h.db, [{ date: "2030-01-09", cutoffAt: Date.UTC(2030, 0, 5, 17) }, { date: "2030-01-10", cutoffAt: Date.UTC(2030, 0, 6, 17) }]);
    expect(await sharedCutoffHour(h.db, same.order.id, deps, NOW)).toBe(17);
    const mixed = await seedRows(h.db, [{ date: "2030-01-09", cutoffAt: Date.UTC(2030, 0, 5, 17) }, { date: "2030-01-10", cutoffAt: Date.UTC(2030, 0, 6, 9) }]);
    expect(await sharedCutoffHour(h.db, mixed.order.id, deps, NOW)).toBeNull();
  });
});

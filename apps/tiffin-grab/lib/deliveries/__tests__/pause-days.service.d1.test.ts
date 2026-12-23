import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { autoResumeIfElapsed, lapseAllElapsedPauses, lapseElapsedPauses, lapseElapsedPausesSafe, listPauseDays, pauseDays, releasePausedDaysDetailed, setAutoMovePaused, sharedCutoffHour } from "../pause-days.service.d1";
import { seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const NOW = Date.UTC(2029, 11, 21);
const FUTURE = Date.UTC(2030, 0, 5);
const deps = testDeps();
const status = async (orderId: string) => (await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId))).map((r) => [r.deliveryDate, r.status]);

describe("pause-days service entry point", () => {
  it("pauses a day (a hold day is spent, logged once), lists it, then resumes it", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }, { date: "2030-01-08", cutoffAt: FUTURE }]);
    const paused = await pauseDays(h.db, order.id, ["2030-01-07"], "usr_x", deps, NOW);
    expect(paused).toMatchObject({ paused: ["2030-01-07"], skipped: [] });
    expect(await status(order.id)).toContainEqual(["2030-01-07", "paused"]);
    expect((await h.db.select().from(s.subscriptionPauses).where(eq(s.subscriptionPauses.orderId, order.id)))).toHaveLength(1);
    expect(await listPauseDays(h.db, order.id, NOW)).toEqual([{ date: "2030-01-07", paused: true }, { date: "2030-01-08", paused: false }]);
    const back = await releasePausedDaysDetailed(h.db, order.id, "all", "usr_x", deps, NOW);
    expect(back.resumed).toEqual(["2030-01-07"]);
    expect(await status(order.id)).toContainEqual(["2030-01-07", "scheduled"]);
  });

  it("the pause budget is enforced and a day past cutoff is refused with nothing written", async () => {
    const limited = testDeps({ limits: { maxPauses: 1, maxPauseDaysTotal: null, maxPauseStretchDays: null } });
    const { order } = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: FUTURE }, { date: "2030-01-08", cutoffAt: FUTURE }, { date: "2030-01-09", cutoffAt: Date.UTC(2029, 11, 20) }]);
    await pauseDays(h.db, order.id, ["2030-01-07"], null, limited, NOW);
    await expect(pauseDays(h.db, order.id, ["2030-01-08"], null, limited, NOW)).rejects.toThrow(/pause limit reached/);
    await expect(pauseDays(h.db, order.id, ["2030-01-09"], null, deps, NOW)).rejects.toThrow(/Cutoff has passed/);
    expect(await status(order.id)).toEqual(expect.arrayContaining([["2030-01-08", "scheduled"], ["2030-01-09", "scheduled"]]));
  });

  it("lapse, the safe variant, the sweep, auto-resume, the shared cutoff hour and the switch are all reachable", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07", status: "paused", cutoffAt: Date.UTC(2029, 11, 20) }, { date: "2030-01-08", cutoffAt: FUTURE }]);
    expect((await lapseElapsedPauses(h.db, order.id, deps, NOW)).lapsed).toBe(1);
    expect((await lapseElapsedPausesSafe(h.db, order.id, deps, NOW)).lapsed).toBe(0);
    expect((await lapseAllElapsedPauses(h.db, deps, NOW)).failed).toBe(0);
    await autoResumeIfElapsed(h.db, order.id, deps, NOW);
    expect(await sharedCutoffHour(h.db, order.id, deps, NOW)).toBe(0);
    expect(await setAutoMovePaused(h.db, order.id, false, "usr_x", deps, NOW)).toMatchObject({ on: false, moved: 0 });
  });
});

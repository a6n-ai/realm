import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appTodayIso } from "@/lib/dates/today";
import { createHoliday, dismissHolidayDay, placeHolidayDay, removeHoliday, renameHoliday, reapplyHoliday, type HolidayAdminDeps } from "../calendar/holidays-admin";
import { NOW_2029, seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const deps: HolidayAdminDeps = { ...testDeps(), today: async (now) => appTodayIso("UTC", now), defaultCutoff: async () => ({ baseCutoffHour: 17, cutoffChanges: [], timezone: "UTC", weekly: null }) };
const rows = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const acts = (orderId: string) => h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, orderId));
const declare = (organizationId: string, o: Partial<Parameters<typeof createHoliday>[1]> = {}, hooks = {}) =>
  createHoliday(h.db, { organizationId, date: "2030-01-07", name: "Snow day", notify: false, ...o }, "usr_x", "all", deps, hooks, NOW_2029);

/** A second plan in the same organization as `of`. */
async function sibling(of: { org: { id: string } }, date: string) {
  const b = await seedRows(h.db, [{ date }]);
  await h.db.update(s.orders).set({ organizationId: of.org.id }).where(eq(s.orders.id, b.order.id));
  await h.db.update(s.deliveries).set({ organizationId: of.org.id }).where(eq(s.deliveries.orderId, b.order.id));
  return b;
}

describe("createHoliday", () => {
  it("closes every plan of the organization on that day, adds their days, and leaves other organizations alone", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const b = await sibling(a, "2030-01-07");
    const outsider = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.deliveries).set({ routeSyncedAt: 3 }).where(eq(s.deliveries.orderId, a.order.id));
    const res = await declare(a.org.id);
    expect(res).toMatchObject({ created: true, days: 1, skipped: 0, closed: 2, needsPlacing: 0, failed: [] });
    expect("stops" in res && res.stops).toEqual(expect.arrayContaining([{ publicId: a.rows[0]!.id, routeSyncedAt: 3 }]));
    for (const o of [a, b]) {
      const r = await rows(o.order.id);
      expect(r.find((x) => x.deliveryDate === "2030-01-07")!.status).toBe("paused");
      expect(r).toHaveLength(2);
    }
    expect((await rows(outsider.order.id)).map((x) => x.status)).toEqual(["scheduled"]);
    await expect(declare(a.org.id)).rejects.toThrow(/already a holiday/);
  });

  it("a range makes one holiday per day; a day already declared is skipped", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    await declare(a.org.id, { date: "2030-01-08" });
    const res = await declare(a.org.id, { date: "2030-01-07", endDate: "2030-01-08" });
    expect(res).toMatchObject({ created: true, days: 1, skipped: 1 });
  });

  it("refuses a past day, a bad name, a too-long range and an organization the caller cannot see; today asks to confirm first", async () => {
    const a = await seedRows(h.db, [{ date: "2029-12-01" }]);
    await expect(declare(a.org.id, { date: "2029-11-30" })).rejects.toThrow(/in the past/);
    await expect(declare(a.org.id, { name: "  " })).rejects.toThrow(/Give the holiday a name/);
    await expect(declare(a.org.id, { name: "<b>x</b>" })).rejects.toThrow(/cannot contain/);
    await expect(declare(a.org.id, { date: "2030-01-07", endDate: "2030-03-01" })).rejects.toThrow(/at most 14 days/);
    await expect(createHoliday(h.db, { organizationId: a.org.id, date: "2030-01-07", name: "x", notify: false }, null, ["other"], deps, {}, NOW_2029)).rejects.toThrow(NotFoundError);
    const ask = await declare(a.org.id, { date: "2029-12-01" });
    expect(ask).toEqual({ created: false, preview: { affected: 1, onRoute: 0, delivered: 0 } });
    expect((await h.db.select().from(s.holidays).where(eq(s.holidays.organizationId, a.org.id)))).toHaveLength(0);
  });

  it("notices ride each order's own commit, only for holidays declared with notices", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const hook = { declared: (cal: import("../calendar/calendar").Calendar) => cal.activity({ type: "note", note: "NOTICE", createdBy: null }) };
    await declare(a.org.id, { notify: true }, hook);
    expect((await acts(a.order.id)).filter((x) => x.note === "NOTICE")).toHaveLength(1);
    const quiet = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await declare(quiet.org.id, { notify: false }, hook);
    expect((await acts(quiet.order.id)).filter((x) => x.note === "NOTICE")).toHaveLength(0);
  });

  it("re-apply closes a plan the first run missed, once", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const first = await declare(a.org.id);
    const late = await sibling(a, "2030-01-07");
    const holiday = (await h.db.select().from(s.holidays).where(eq(s.holidays.organizationId, a.org.id)))[0]!;
    expect(await reapplyHoliday(h.db, holiday.id, "usr_x", "all", deps, {}, NOW_2029)).toMatchObject({ closed: 1, failed: [] });
    expect((await rows(late.order.id)).find((x) => x.deliveryDate === "2030-01-07")!.status).toBe("paused");
    expect(await reapplyHoliday(h.db, holiday.id, "usr_x", "all", deps, {}, NOW_2029)).toMatchObject({ closed: 0 });
    void first;
  });
});

describe("removeHoliday, place, dismiss, rename", () => {
  it("removing puts every plan's day back, drops the added days and deletes the holiday", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const res = await declare(a.org.id);
    const id = "id" in res ? res.id : "";
    const out = await removeHoliday(h.db, id, "usr_x", "all", deps, {}, NOW_2029);
    expect(out).toMatchObject({ restored: 1, left: 0, failed: [], removed: true, stillOwed: 0 });
    expect((await rows(a.order.id)).map((x) => [x.deliveryDate, x.status])).toEqual([["2030-01-07", "scheduled"]]);
    expect(await h.db.select().from(s.holidays).where(eq(s.holidays.id, id))).toHaveLength(0);
  });

  it("a day that cannot go back stays owed and keeps the holiday; a past or cutoff-passed holiday cannot be removed", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: Date.UTC(2029, 10, 1) }]);
    await h.db.update(s.orders).set({ trialLength: 1 }).where(eq(s.orders.id, a.order.id));
    const res = await declare(a.org.id);
    const id = "id" in res ? res.id : "";
    expect(await removeHoliday(h.db, id, "usr_x", "all", deps, {}, NOW_2029)).toMatchObject({ restored: 0, stillOwed: 1, removed: false });
    expect(await h.db.select().from(s.holidays).where(eq(s.holidays.id, id))).toHaveLength(1);
    await expect(removeHoliday(h.db, id, "usr_x", "all", deps, {}, Date.UTC(2030, 0, 7))).rejects.toThrow(/Only a future holiday/);
    await expect(removeHoliday(h.db, id, "usr_x", "all", deps, {}, Date.UTC(2030, 0, 6, 18))).rejects.toThrow(/cutoff/);
  });

  it("staff place a waiting day; a dismissed day cannot be placed or dismissed again", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    await h.db.update(s.orders).set({ trialLength: 1 }).where(eq(s.orders.id, a.order.id));
    await declare(a.org.id, { date: "2030-01-07" });
    await declare(a.org.id, { date: "2030-01-08" });
    const [mon, tue] = a.rows;
    expect(await placeHolidayDay(h.db, mon!.id, "2030-01-14", "usr_x", "all", deps, NOW_2029)).toEqual(["2030-01-14"]);
    await dismissHolidayDay(h.db, tue!.id, "usr_x", "all", NOW_2029);
    await expect(dismissHolidayDay(h.db, tue!.id, "usr_x", "all", NOW_2029)).rejects.toThrow(/Nothing to dismiss/);
    await expect(placeHolidayDay(h.db, tue!.id, "2030-01-15", "usr_x", "all", deps, NOW_2029)).rejects.toThrow(ValidationError);
    await expect(dismissHolidayDay(h.db, mon!.id, "usr_x", ["nobody"], NOW_2029)).rejects.toThrow(NotFoundError);
  });

  it("renames within the caller's scope only", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const res = await declare(a.org.id);
    const id = "id" in res ? res.id : "";
    await renameHoliday(h.db, id, " New name ", null, "all");
    expect((await h.db.select().from(s.holidays).where(eq(s.holidays.id, id)))[0]!.name).toBe("New name");
    await expect(renameHoliday(h.db, id, "x", null, ["other"])).rejects.toThrow(NotFoundError);
    await expect(renameHoliday(h.db, id, "x", null, [])).rejects.toThrow(NotFoundError);
  });
});

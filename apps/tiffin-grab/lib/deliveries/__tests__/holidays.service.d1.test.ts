import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { NotFoundError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appTodayIso } from "@/lib/dates/today";
import {
  checkoutHolidayDates, createHoliday, dismissHolidayDay, getHolidayDetail, holidayHooksD1, holidayNamesForUser, holidayOutcome, holidaysOn,
  listDeclarableOrganizations, listHolidays, listNeedsPlacing, reapplyHoliday, removeHoliday, type HolidayAdminDeps,
} from "../holidays.service.d1";
import { NOW_2029, seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const deps: HolidayAdminDeps = { ...testDeps(), today: async (now) => appTodayIso("UTC", now), defaultCutoff: async () => ({ baseCutoffHour: 17, cutoffChanges: [], timezone: "UTC", weekly: null }) };
const hooks = () => holidayHooksD1(h.db);
const declare = (organizationId: string, o: Partial<Parameters<typeof createHoliday>[1]> = {}) =>
  createHoliday(h.db, { organizationId, date: "2030-01-07", name: "Snow day", notify: false, ...o }, "usr_x", "all", deps, hooks(), NOW_2029);
const mail = (userId: string) => h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, userId));

describe("customer notices", () => {
  it("a declare with notices queues one mail in the order's own commit; without notices none", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await declare(a.org.id, { notify: true });
    const sent = await mail(a.order.userId!);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ event: "holiday_declared", status: "pending" });
    expect(sent[0]!.idempotencyKey).toMatch(/^holiday:.+:.+/);
    expect(JSON.stringify(sent[0]!.payload)).toContain("added back at the end of your plan");

    const quiet = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await declare(quiet.org.id, { notify: false });
    expect(await mail(quiet.order.userId!)).toHaveLength(0);
  });

  it("removing tells only a customer who was told about the closure", async () => {
    const told = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const t = await declare(told.org.id, { notify: true });
    await removeHoliday(h.db, "id" in t ? t.id : "", "usr_x", "all", deps, hooks(), NOW_2029);
    expect((await mail(told.order.userId!)).map((m) => m.event).sort()).toEqual(["holiday_declared", "holiday_removed"]);

    const quiet = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const q = await declare(quiet.org.id, { notify: false });
    await removeHoliday(h.db, "id" in q ? q.id : "", "usr_x", "all", deps, hooks(), NOW_2029);
    expect(await mail(quiet.order.userId!)).toHaveLength(0);
  });

  it("a retry never queues the mail twice", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const res = await declare(a.org.id, { notify: true });
      await reapplyHoliday(h.db, "id" in res ? res.id : "", "usr_x", "all", deps, hooks(), NOW_2029);
    expect(await mail(a.order.userId!)).toHaveLength(1);
  });
});

describe("readers", () => {
  it("lists holidays with their closed count, scoped to the visible organizations", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await declare(a.org.id);
    const own = (await listHolidays(h.db, [a.org.id])).filter((r) => r.organizationId === a.org.id);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ name: "Snow day", date: "2030-01-07", closed: 1, organizationName: a.org.name });
    expect(await listHolidays(h.db, [])).toEqual([]);
    expect((await listHolidays(h.db, ["org_other"])).filter((r) => r.organizationId === a.org.id)).toEqual([]);
    expect(await holidaysOn(h.db, "2030-01-07", [a.org.id])).toEqual([{ name: "Snow day", organizationName: a.org.name }]);
    expect(await holidaysOn(h.db, "2030-01-07", [])).toEqual([]);
    expect((await listDeclarableOrganizations(h.db, [a.org.id])).map((o) => o.id)).toEqual([a.org.id]);
    expect(await listDeclarableOrganizations(h.db, [])).toEqual([]);
  });

  it("the detail says where each closed day went, and refuses an organization the caller cannot see", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const res = await declare(a.org.id);
    const id = "id" in res ? res.id : "";
    const d = await getHolidayDetail(h.db, id, [a.org.id]);
    expect(d.stats).toMatchObject({ closed: 1, placed: 1, needsPlacing: 0, customers: 1 });
    expect(d.rows[0]!.outcome.kind).toBe("placed");
    await expect(getHolidayDetail(h.db, id, ["org_other"])).rejects.toThrow(NotFoundError);
    await expect(getHolidayDetail(h.db, id, [])).rejects.toThrow(NotFoundError);
  });

  it("a trial's closed day waits in Needs placing until staff dismiss it", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.orders).set({ trialLength: 3 } as never).where(eq(s.orders.id, a.order.id));
    const res = await declare(a.org.id);
    const waiting = (await listNeedsPlacing(h.db, [a.org.id])).filter((r) => r.orderPublicId === a.order.id);
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ date: "2030-01-07", trial: true, held: false, holidayName: "Snow day" });
    expect(waiting[0]).toMatchObject({ why: "Trial: never placed automatically.", mail: null });
    expect(waiting[0]!.canGo).toHaveLength(1);
    expect(waiting[0]!.minDate <= waiting[0]!.canGo![0]!).toBe(true);
    expect(waiting[0]!.options.length).toBeGreaterThan(1);
    expect(waiting[0]!.options.slice(0, 1)).toEqual(waiting[0]!.canGo);
    expect([...waiting[0]!.options].sort()).toEqual(waiting[0]!.options);
    expect(await listNeedsPlacing(h.db, [])).toEqual([]);
    expect((await getHolidayDetail(h.db, "id" in res ? res.id : "", "all")).rows[0]!.outcome).toEqual({ kind: "needs_placing", trial: true });
    await dismissHolidayDay(h.db, waiting[0]!.deliveryPublicId, "usr_x", [a.org.id], NOW_2029);
    expect((await listNeedsPlacing(h.db, [a.org.id])).filter((r) => r.orderPublicId === a.order.id)).toEqual([]);
    expect((await getHolidayDetail(h.db, "id" in res ? res.id : "", "all")).rows[0]!.outcome).toEqual({ kind: "dismissed" });
  });

  it("outcome rules: placed beats moved beats dismissed beats back on", () => {
    const base = { status: "paused", tiffinUnits: 1, orderStatus: "active", trial: false, dismissed: false, extraDates: [], makeupDate: null, mergedDate: null };
    expect(holidayOutcome({ ...base, extraDates: ["b", "a"], makeupDate: "x" })).toEqual({ kind: "placed", dates: ["a", "b"] });
    expect(holidayOutcome({ ...base, makeupDate: "x" })).toEqual({ kind: "moved", date: "x", merged: false });
    expect(holidayOutcome({ ...base, mergedDate: "y", dismissed: true })).toEqual({ kind: "moved", date: "y", merged: true });
    expect(holidayOutcome({ ...base, dismissed: true })).toEqual({ kind: "dismissed" });
    expect(holidayOutcome({ ...base, status: "scheduled" })).toEqual({ kind: "back_on" });
    expect(holidayOutcome({ ...base, orderStatus: "cancelled" })).toEqual({ kind: "cancelled" });
  });

  it("a customer sees the holiday names of their own clients; checkout sees the default client's dates", async () => {
    const a = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.insert(s.holidays).values({ organizationId: a.org.id, date: "2030-02-01", name: "Reading week" } as never);
    expect(await holidayNamesForUser(h.db, a.order.userId!, "2030-01-01")).toEqual({ "2030-02-01": "Reading week" });
    expect(await holidayNamesForUser(h.db, a.order.userId!, "2030-03-01")).toEqual({});
    expect(await holidayNamesForUser(h.db, "usr_none", "2030-01-01")).toEqual({});
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, a.org.id));
    expect(await checkoutHolidayDates(h.db, "2030-01-15")).toEqual(["2030-02-01"]);
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never).where(eq(s.organization.id, a.org.id));
  });
});

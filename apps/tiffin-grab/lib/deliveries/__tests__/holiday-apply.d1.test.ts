import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { applyHolidaysToOrder, placeHolidayExtrasForOrder, undoHolidayForOrder } from "../calendar/holiday-apply";
import { NOW_2029, seedHoliday, seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const all = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
const apply = (orderId: string, deps = testDeps()) => applyHolidaysToOrder(h.db, orderId, deps, "usr_x", NOW_2029);
const undo = (orderId: string, holidayId: string) => undoHolidayForOrder(h.db, orderId, holidayId, "usr_x", NOW_2029);

describe("holidays on the in-memory calendar", () => {
  it("closes a delivery on a holiday and adds a day after the plan end, no pause budget touched", async () => {
    const { order, org, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    const hol = await seedHoliday(h.db, org.id, "2030-01-07", "Snow day");
    const res = await apply(order.id);
    expect(res).toMatchObject([{ deliveryId: mon!.id, date: "2030-01-07", holidayId: hol.id, extraDates: ["2030-01-09"], needsPlacing: null }]);
    const rows = await all(order.id);
    expect(rows.find((r) => r.id === mon!.id)).toMatchObject({ status: "paused", holidayId: hol.id });
    expect(rows.find((r) => r.deliveryDate === "2030-01-09")).toMatchObject({ status: "scheduled", holidayExtraForDeliveryId: mon!.id, tiffinUnits: 1, coversDates: ["2030-01-09"], organizationId: org.id });
    expect(await apply(order.id)).toEqual([]); // idempotent: a closed row is no longer scheduled
  });

  it("closes a trial but leaves its day for staff, and a plan whose next day belongs to another plan too", async () => {
    const trial = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.orders).set({ trialLength: 1 }).where(eq(s.orders.id, trial.order.id));
    await seedHoliday(h.db, trial.org.id, "2030-01-07");
    expect(await apply(trial.order.id)).toMatchObject([{ extraDates: [], needsPlacing: "trial" }]);
    const clash = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await seedHoliday(h.db, clash.org.id, "2030-01-07");
    const res = await apply(clash.order.id, testDeps({ otherOn: { "2030-01-08": "2029-01-01" } }));
    expect(res[0]!.needsPlacing).toMatch(/another plan runs on/);
    expect(await all(clash.order.id)).toHaveLength(1);
  });

  it("leaves a delivered day, a closed plan and another organization alone", async () => {
    const { order, org, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "success" }).where(eq(s.deliveries.id, mon!.id));
    await seedHoliday(h.db, org.id, "2030-01-07");
    expect(await apply(order.id)).toEqual([]);
    const other = await seedRows(h.db, [{ date: "2030-01-07" }]);
    expect(await apply(other.order.id)).toEqual([]);
  });

  it("undo puts the day back and deletes the untouched extra", async () => {
    const { order, org, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const hol = await seedHoliday(h.db, org.id, "2030-01-07");
    await apply(order.id);
    const res = await undo(order.id, hol.id);
    expect(res).toMatchObject({ restored: ["2030-01-07"], left: [], owed: [] });
    const rows = await all(order.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: mon!.id, status: "scheduled", holidayId: null });
  });

  it("undo keeps an extra a customer changed, and owes a day that has no extra", async () => {
    const { order, org, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const hol = await seedHoliday(h.db, org.id, "2030-01-07");
    await apply(order.id);
    const extra = (await all(order.id)).find((r) => r.holidayExtraForDeliveryId === mon!.id)!;
    await h.db.update(s.deliveries).set({ city: "Elsewhere" }).where(eq(s.deliveries.id, extra.id)); // address override = touched
    const res = await undo(order.id, hol.id);
    expect(res).toMatchObject({ restored: [], left: ["2030-01-07"], owed: [] });
    expect((await all(order.id)).find((r) => r.id === mon!.id)).toMatchObject({ status: "skipped", holidayId: null });

    const owed = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: Date.UTC(2029, 10, 1) }]); // cutoff already passed: it cannot go back on
    await h.db.update(s.orders).set({ trialLength: 1 }).where(eq(s.orders.id, owed.order.id));
    const hol2 = await seedHoliday(h.db, owed.org.id, "2030-01-07");
    await apply(owed.order.id);
    expect(await undo(owed.order.id, hol2.id)).toMatchObject({ owed: ["2030-01-07"] });
  });

  it("staff place a closed day the system could not, and a dismissed or moved day refuses", async () => {
    const { order, org, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.orders).set({ trialLength: 1 }).where(eq(s.orders.id, order.id));
    await seedHoliday(h.db, org.id, "2030-01-07");
    await apply(order.id);
    expect(await placeHolidayExtrasForOrder(h.db, order.id, testDeps(), mon!.id, "2030-01-14", "usr_x", NOW_2029)).toEqual(["2030-01-14"]);
    await expect(placeHolidayExtrasForOrder(h.db, order.id, testDeps(), mon!.id, "2030-01-14", "usr_x", NOW_2029)).rejects.toThrow(/Nothing to place/);
    await expect(placeHolidayExtrasForOrder(h.db, order.id, testDeps(), mon!.id, "2020-01-01", "usr_x", NOW_2029)).rejects.toThrow(ValidationError);
  });
});

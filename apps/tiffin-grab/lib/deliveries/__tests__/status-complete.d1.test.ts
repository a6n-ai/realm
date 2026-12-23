import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { completeFinishedOrders, maybeComplete } from "../calendar/complete";
import { cancelOrderDeliveries } from "../calendar/cancel";
import { adminSetDeliveryStatus } from "../calendar/status";
import { seedRows, testDeps } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const DAY = Date.UTC(2030, 0, 7, 12); // Mon 2030-01-07 noon UTC: that day has come
const EARLY = Date.UTC(2029, 11, 1);
const row = async (id: string) => (await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, id)))[0]!;
const setStatus = (orderId: string, id: string, status: "upcoming" | "delivered" | "not_delivered", now = DAY) => adminSetDeliveryStatus(h.db, orderId, id, status, "usr_x", testDeps(), now);
const acts = (orderId: string) => h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, orderId));

describe("adminSetDeliveryStatus", () => {
  it("marks a day delivered, then back to upcoming, logging each", async () => {
    const { order, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await setStatus(order.id, mon!.id, "delivered");
    expect(await row(mon!.id)).toMatchObject({ status: "scheduled", optimoCompletionStatus: "success" });
    await setStatus(order.id, mon!.id, "upcoming");
    expect(await row(mon!.id)).toMatchObject({ status: "scheduled", optimoCompletionStatus: null, optimoCompletedAt: null });
    expect((await acts(order.id)).map((a) => a.note)).toEqual(expect.arrayContaining(["Admin set delivery status to Delivered"]));
  });

  it("refuses Delivered before the day, and a no-op change writes nothing", async () => {
    const { order, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await expect(setStatus(order.id, mon!.id, "delivered", EARLY)).rejects.toThrow(/hasn't come yet/);
    await setStatus(order.id, mon!.id, "upcoming", EARLY);
    expect(await acts(order.id)).toHaveLength(0);
  });

  it("after the day came, not-delivered records a failure and returns the stop to remove", async () => {
    const { order, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await h.db.update(s.deliveries).set({ routeSyncedAt: 5 }).where(eq(s.deliveries.id, mon!.id));
    const res = await setStatus(order.id, mon!.id, "not_delivered");
    expect(res.oldStop).toEqual({ publicId: mon!.id, routeSyncedAt: 5 });
    expect(await row(mon!.id)).toMatchObject({ status: "skipped", optimoCompletionStatus: "failed", optimoCompletionNote: "Marked not delivered by staff" });
    await setStatus(order.id, mon!.id, "upcoming"); // an OptimoRoute-style failure can be corrected
    expect(await row(mon!.id)).toMatchObject({ status: "scheduled", optimoCompletionStatus: null });
  });

  it("before the day not-delivered is a hold, and a hold cannot go back to the day", async () => {
    const { order, rows: [mon] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    await setStatus(order.id, mon!.id, "not_delivered", EARLY);
    expect(await row(mon!.id)).toMatchObject({ status: "skipped", optimoCompletionStatus: null });
    await expect(setStatus(order.id, mon!.id, "upcoming", EARLY)).rejects.toThrow(/on-hold tiffin/);
  });

  it("refuses an OptimoRoute-confirmed delivery, a moved row, a cancelled row and a closed plan", async () => {
    const { order, rows: [a, b, c] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }, { date: "2030-01-09", status: "cancelled" }]);
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "success", routeSyncedAt: 9 }).where(eq(s.deliveries.id, a!.id));
    await expect(setStatus(order.id, a!.id, "not_delivered")).rejects.toThrow(/OptimoRoute confirmed/);
    await h.db.update(s.deliveries).set({ mergedIntoDeliveryId: a!.id }).where(eq(s.deliveries.id, b!.id));
    await expect(setStatus(order.id, b!.id, "delivered")).rejects.toThrow(/were moved/);
    await expect(setStatus(order.id, c!.id, "upcoming")).rejects.toThrow(/cancelled/);
    await h.db.update(s.orders).set({ status: "cancelled" }).where(eq(s.orders.id, order.id));
    await expect(setStatus(order.id, a!.id, "upcoming")).rejects.toThrow(ValidationError);
  });

  it("a paused day before cutoff comes back as resume and writes nothing; past cutoff it lapses to a hold first", async () => {
    const { order, rows: [p] } = await seedRows(h.db, [{ date: "2030-01-07", status: "paused", cutoffAt: Date.UTC(2030, 0, 6) }]);
    const res = await setStatus(order.id, p!.id, "upcoming", EARLY);
    expect(res).toEqual({ oldStop: null, resume: "2030-01-07" });
    expect((await row(p!.id)).status).toBe("paused");
    await expect(setStatus(order.id, p!.id, "upcoming", DAY)).rejects.toThrow(/on-hold tiffin/); // lapsed pause = a staff-final hold
    expect((await row(p!.id)).status).toBe("paused"); // a refusal writes nothing, the lapse included (the Postgres transaction rolled it back too)
  });
});

describe("maybeComplete", () => {
  const AFTER = Date.UTC(2030, 1, 1);
  it("closes an active plan once nothing is left, once, with the notice and a log line", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    const res = await maybeComplete(h.db, order.id, testDeps(), AFTER);
    expect(res.completed).toBe(true);
    expect(res.notice).toMatchObject({ dedupeKey: `order_completed:${order.id}` });
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.status).toBe("completed");
    expect((await acts(order.id)).filter((a) => a.toStatus === "completed")).toHaveLength(1);
    expect((await maybeComplete(h.db, order.id, testDeps(), AFTER)).completed).toBe(false);
  });

  it("keeps the plan open while a day is still ahead, or a hold lacks its make-up", async () => {
    const ahead = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-03-01" }]);
    expect((await maybeComplete(h.db, ahead.order.id, testDeps(), AFTER)).completed).toBe(false);
    const held = await seedRows(h.db, [{ date: "2030-01-07", status: "skipped" }]);
    expect((await maybeComplete(h.db, held.order.id, testDeps(), AFTER)).completed).toBe(false);
    const made = await seedRows(h.db, [{ date: "2030-01-07", status: "skipped" }]);
    await h.db.insert(s.deliveries).values({ orderId: made.order.id, organizationId: made.order.organizationId, deliveryDate: "2030-01-08", status: "scheduled", cutoffAt: 1, coversDates: ["2030-01-08"], tiffinUnits: 1, makeupForDeliveryId: made.rows[0]!.id } as never);
    expect((await maybeComplete(h.db, made.order.id, testDeps(), AFTER)).completed).toBe(true);
  });

  it("a holiday-closed day settled by its extra day is not debt", async () => {
    const { order, rows: [closed] } = await seedRows(h.db, [{ date: "2030-01-07", status: "paused" }]);
    await h.db.insert(s.deliveries).values({ orderId: order.id, organizationId: order.organizationId, deliveryDate: "2030-01-08", status: "scheduled", cutoffAt: 1, coversDates: ["2030-01-08"], tiffinUnits: 1, holidayExtraForDeliveryId: closed!.id } as never);
    expect((await maybeComplete(h.db, order.id, testDeps(), AFTER)).completed).toBe(true);
  });

  it("two concurrent sweeps complete the plan exactly once; the nightly sweep counts and ignores non-active", async () => {
    const { order } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const [a, b] = await Promise.all([maybeComplete(h.db, order.id, testDeps(), AFTER), maybeComplete(h.db, order.id, testDeps(), AFTER)]);
    expect([a.completed, b.completed].filter(Boolean)).toHaveLength(1);
    expect((await acts(order.id)).filter((x) => x.toStatus === "completed")).toHaveLength(1);
    const sweep = await completeFinishedOrders(h.db, testDeps(), AFTER);
    expect(sweep.completed).toBeGreaterThanOrEqual(0);
    expect(sweep.checked).toBeGreaterThan(0);
  });
});

describe("cancelOrderDeliveries", () => {
  it("cancels scheduled and paused rows, returns their stops, leaves held and delivered history alone, and is repeatable", async () => {
    const { order, rows: [a, b, c] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08", status: "paused" }, { date: "2030-01-09", status: "skipped" }]);
    await h.db.update(s.deliveries).set({ routeSyncedAt: 4 }).where(eq(s.deliveries.id, a!.id));
    const stops = await cancelOrderDeliveries(h.db, order.id);
    expect(stops.toSorted((x, y) => x.publicId.localeCompare(y.publicId))).toEqual([{ publicId: a!.id, routeSyncedAt: 4 }, { publicId: b!.id, routeSyncedAt: null }].toSorted((x, y) => x.publicId.localeCompare(y.publicId)));
    expect((await row(a!.id)).status).toBe("cancelled");
    expect((await row(b!.id)).status).toBe("cancelled");
    expect((await row(c!.id)).status).toBe("skipped");
    expect(await cancelOrderDeliveries(h.db, order.id)).toEqual([]);
  });
});

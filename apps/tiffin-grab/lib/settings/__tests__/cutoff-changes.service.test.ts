import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import { cutoffMsFor } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { app, cutoffChanges, deliveries, notificationTemplate, orders } = await import("@/db/schema");
const { notificationTables } = await import("@/lib/notifications/tables");
const { getAppSettings, settingsCache } = await import("@/lib/settings");
const { appTodayIso } = await import("@/lib/dates/today");
const { sharedCutoffHour } = await import("@/lib/deliveries/pause-days.service");
const { cancelCutoffChange, createCutoffChange, listCutoffChanges } = await import("../cutoff-changes.service");
const { makeTripOrder, resetTrips } = await import("../../services/__tests__/trip-fixture");

const TZ = "America/Toronto";
const A = "SUB-CUTSVC0001";
const B = "SUB-CUTSVC0002";
const C = "SUB-CUTSVC0003";
const PFX = "tcutsvc";
const outbox = notificationTables.notificationOutbox;

let original: typeof app.$inferSelect;
const reset = async () => {
  vi.useRealTimers();
  await db.delete(cutoffChanges);
  await db.delete(outbox).where(like(outbox.dedupeKey, "cutoff%"));
  // B first: one test hands B's plan to A's customer, who cannot be deleted while it exists.
  await resetTrips(B, `${PFX}b`);
  await resetTrips(C, `${PFX}c`);
  await resetTrips(A, `${PFX}a`);
  original ??= (await db.select().from(app).limit(1))[0]!;
  await db.update(app).set({ cutoffHour: 18, timezone: TZ });
  await settingsCache.evictAll();
};
beforeEach(reset);
afterAll(async () => {
  await reset();
  await db.update(app).set({ cutoffHour: original.cutoffHour, timezone: original.timezone });
  await settingsCache.evictAll();
});

const stamped = async (orderId: bigint) =>
  Object.fromEntries((await db.select().from(deliveries).where(eq(deliveries.orderId, orderId))).map((r) => [r.deliveryDate, r.cutoffAt]));
const at = (date: string, hour: number) => cutoffMsFor(date, hour, TZ);
const sent = async (prefix: string, userId: bigint) =>
  (await db.select().from(outbox).where(like(outbox.dedupeKey, `${prefix}:%:${userId}:%`)));
const bodyOf = (rows: { payload: unknown }[]) => (rows[0]!.payload as { body: string }).body;

describe("createCutoffChange", () => {
  // The engine drops a notice that has no template row, and nothing else creates one for this event.
  it("creates the missing mail and in-app templates, and keeps staff edits", async () => {
    const mine = eq(notificationTemplate.event, "cutoff_changed" as never);
    await db.delete(notificationTemplate).where(mine);
    await createCutoffChange({ fromDate: "2030-01-09", untilDate: "2030-01-09", hour: 12 }, null);
    const made = await db.select().from(notificationTemplate).where(mine);
    expect(made.map((r) => r.channel).sort()).toEqual(["email", "in_app"]);
    expect(made.find((r) => r.channel === "email")!.html).toContain("{{cutoff.outcome}}");

    await db.update(notificationTemplate).set({ subject: "Staff wording" }).where(mine);
    await createCutoffChange({ fromDate: "2030-01-14", untilDate: "2030-01-14", hour: 12 }, null);
    expect((await db.select().from(notificationTemplate).where(mine)).map((r) => r.subject)).toEqual(["Staff wording", "Staff wording"]);
    await db.delete(notificationTemplate).where(mine);
  });

  it("re-stamps only open rows inside the range", async () => {
    const { order, fri } = await makeTripOrder(A, `${PFX}a`);
    const frozen = Date.now() - 1000;
    await db.update(deliveries).set({ cutoffAt: frozen }).where(eq(deliveries.id, fri.id));
    await createCutoffChange({ fromDate: "2030-01-09", untilDate: "2030-01-11", hour: 12 }, null);
    expect(await stamped(order.id)).toEqual({ "2030-01-07": at("2030-01-07", 18), "2030-01-09": at("2030-01-09", 12), "2030-01-11": frozen });
  });

  it("gives deliveries made afterwards inside the range the changed hour", async () => {
    await createCutoffChange({ fromDate: "2030-01-09", untilDate: "2030-01-09", hour: 12 }, null);
    const { order } = await makeTripOrder(A, `${PFX}a`);
    expect(await stamped(order.id)).toEqual({ "2030-01-07": at("2030-01-07", 18), "2030-01-09": at("2030-01-09", 12), "2030-01-11": at("2030-01-11", 18) });
  });

  it.each([
    [{ fromDate: "2030-01-09", hour: 24 }, /0–23/],
    [{ fromDate: "2030-01-09", hour: 12.5 }, /0–23/],
    [{ fromDate: "2030-02-30", hour: 12 }, /valid date/],
    [{ fromDate: "2030-01-09", untilDate: "2030-13-01", hour: 12 }, /valid date/],
    [{ fromDate: "2030-01-09", untilDate: "2030-01-08", hour: 12 }, /before the first/],
    [{ fromDate: "2020-01-01", hour: 12 }, /past/],
  ])("rejects %j", async (input, message) => {
    await expect(createCutoffChange(input, null)).rejects.toThrow(message);
    expect(await db.select().from(cutoffChanges)).toEqual([]);
  });

  // 15:00 in Toronto on Mon Jan 7: tomorrow still closes at 18:00 today, but an earlier hour would be past.
  it("rejects a start whose new cutoff is already past, naming the next open date", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2030-01-07T20:00:00Z") });
    await expect(createCutoffChange({ fromDate: "2030-01-08", hour: 12 }, null)).rejects.toThrow("Start from Wed, Jan 9");
    await expect(createCutoffChange({ fromDate: "2030-01-07", hour: 22 }, null)).rejects.toThrow("Start from Tue, Jan 8");
  });

  it("rejects a start whose current cutoff is already past", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2030-01-08T00:00:00Z") });
    await expect(createCutoffChange({ fromDate: "2030-01-08", hour: 22 }, null)).rejects.toThrow("Start from Wed, Jan 9");
  });
});

describe("cancelCutoffChange", () => {
  it("restores the hour, drops the change from the list and tells customers", async () => {
    const { order } = await makeTripOrder(A, `${PFX}a`);
    const { publicId } = await createCutoffChange({ fromDate: "2030-01-09", hour: 12 }, null);
    expect(await listCutoffChanges()).toEqual([{ publicId, fromDate: "2030-01-09", untilDate: null, hour: 12 }]);
    await cancelCutoffChange(publicId, null);
    expect(await stamped(order.id)).toEqual({ "2030-01-07": at("2030-01-07", 18), "2030-01-09": at("2030-01-09", 18), "2030-01-11": at("2030-01-11", 18) });
    expect(await listCutoffChanges()).toEqual([]);
    expect((await getAppSettings()).cutoffChanges).toEqual([]);
    const cancelled = await sent("cutoff_cancelled", order.userId!);
    expect(cancelled.map((r) => r.channel).sort()).toEqual(["email", "in_app"]);
    expect(bodyOf(cancelled)).toBe("Changes close at 6:00 pm the day before each delivery again.");
    await expect(cancelCutoffChange(publicId, null)).rejects.toThrow(/not found/i);
  });

  it("refuses one that has ended, and does not list it", async () => {
    const today = appTodayIso(TZ);
    const [row] = await db.insert(cutoffChanges).values({ fromDate: addDaysIso(today, -3), untilDate: today, hour: 12 }).returning();
    expect(await listCutoffChanges()).toEqual([]);
    await expect(cancelCutoffChange(row!.publicId, null)).rejects.toThrow(/already ended/);
  });

  // 15:00 in Toronto on Mon Jan 7: tomorrow's rows close at 20:00 today; going back to 12:00 would lock them at once.
  it("refuses when it would move tomorrow's cutoff into the past", async () => {
    await db.update(app).set({ cutoffHour: 12 });
    await settingsCache.evictAll();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2030-01-07T20:00:00Z") });
    const [row] = await db.insert(cutoffChanges).values({ fromDate: "2030-01-08", hour: 20 }).returning();
    await expect(cancelCutoffChange(row!.publicId, null)).rejects.toThrow(/after midnight/);
    expect((await db.select().from(cutoffChanges))[0]!.cancelledAt).toBeNull();
  });
});

describe("cutoff notices", () => {
  it("tells only customers with a delivery on the dates of a temporary change, once each", async () => {
    const a = await makeTripOrder(A, `${PFX}a`);
    const b = await makeTripOrder(B, `${PFX}b`);
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, b.wed.id));
    const { publicId } = await createCutoffChange({ fromDate: "2030-01-08", untilDate: "2030-01-10", hour: 12 }, null);
    const rows = await sent("cutoff", a.order.userId!);
    expect(rows.map((r) => r.dedupeKey).sort()).toEqual([`cutoff:${publicId}:${a.order.userId}:email`, `cutoff:${publicId}:${a.order.userId}:in_app`]);
    expect(bodyOf(rows)).toBe("For deliveries from Tue, Jan 8 to Thu, Jan 10, changes close at 12:00 pm the day before.");
    expect(rows[0]!.payload).toMatchObject({ vars: { brand: "tiffingrab", cutoff: { customerName: "there", newTime: "12:00 pm", fromDate: "Tue, Jan 8", untilDate: "Thu, Jan 10" } } });
    expect(await sent("cutoff", b.order.userId!)).toEqual([]);
  });

  it("tells nobody when notify is off, on a change or on its cancel", async () => {
    const a = await makeTripOrder(A, `${PFX}a`);
    const { publicId } = await createCutoffChange({ fromDate: "2030-01-09", hour: 12, notify: false }, null);
    await cancelCutoffChange(publicId, null, false);
    expect(await sent("cutoff", a.order.userId!)).toEqual([]);
    expect(await sent("cutoff_cancelled", a.order.userId!)).toEqual([]);
    expect(await stamped(a.order.id)).toMatchObject({ "2030-01-09": at("2030-01-09", 18) });
  });

  it.each([
    ["temporary", { fromDate: "2030-01-09", untilDate: "2030-01-09", hour: 12 }],
    ["permanent", { fromDate: "2030-01-09", hour: 12 }],
  ])("tells a customer whose payment is unconfirmed about a %s change", async (_, input) => {
    const a = await makeTripOrder(A, `${PFX}a`);
    await db.update(orders).set({ status: "pending" }).where(eq(orders.id, a.order.id));
    await createCutoffChange(input, null);
    expect(await sent("cutoff", a.order.userId!)).toHaveLength(2);
  });

  it("leaves out an unconfirmed order that has no delivery coming", async () => {
    const a = await makeTripOrder(A, `${PFX}a`);
    await db.update(orders).set({ status: "pending" }).where(eq(orders.id, a.order.id));
    await db.delete(deliveries).where(eq(deliveries.orderId, a.order.id));
    await createCutoffChange({ fromDate: "2030-01-09", hour: 12 }, null);
    expect(await sent("cutoff", a.order.userId!)).toEqual([]);
  });

  it("knows when the open days of a plan no longer share one cutoff hour", async () => {
    const a = await makeTripOrder(A, `${PFX}a`);
    expect(await sharedCutoffHour(a.order.id)).toBe(18);
    await createCutoffChange({ fromDate: "2030-01-09", untilDate: "2030-01-09", hour: 12 }, null);
    expect(await sharedCutoffHour(a.order.id)).toBeNull();
  });

  it("tells every customer with a running plan about a permanent change, one notice for two plans", async () => {
    const a = await makeTripOrder(A, `${PFX}a`);
    const b = await makeTripOrder(B, `${PFX}b`);
    // B's plan moves to A's customer, plus a finished plan for B that must not count.
    await db.update(orders).set({ userId: a.order.userId }).where(eq(orders.id, b.order.id));
    const done = await makeTripOrder(C, `${PFX}c`);
    await db.update(orders).set({ status: "completed" }).where(eq(orders.id, done.order.id));
    await createCutoffChange({ fromDate: "2030-02-01", hour: 20 }, null);
    const rows = await sent("cutoff", a.order.userId!);
    expect(rows).toHaveLength(2);
    expect(bodyOf(rows)).toBe("From Fri, Feb 1, changes close at 8:00 pm the day before each delivery.");
    expect(await sent("cutoff", done.order.userId!)).toEqual([]);
  });
});

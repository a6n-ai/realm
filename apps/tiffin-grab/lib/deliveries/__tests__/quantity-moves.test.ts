import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { addDaysIso } from "@foundry/commons/util/dates";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks, deliveryExtraTiffins, deliveryMoves, orders } = await import("@/db/schema");
const { grantComplimentaryTiffin, redeliverTrip, rescheduleDelivery, shiftMissedDeliveries } = await import("../deliveries.service");
const { movePausedTiffinsToEnd } = await import("../pause-auto-move");
const { combinedCapError } = await import("../schedule/coverage");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("../../menu/__tests__/quantity-fixtures");

const S = startSunday();
const day = (n: number) => addDaysIso(S, n);

const rows = (orderId: bigint) => db.select().from(deliveries).where(eq(deliveries.orderId, orderId)).orderBy(asc(deliveries.deliveryDate));
async function on(orderId: bigint, date: string) {
  const row = (await rows(orderId)).find((r) => r.deliveryDate === date);
  if (!row) throw new Error(`no delivery on ${date}`);
  return row;
}
const move = async (orderId: bigint, from: string, to: string) => rescheduleDelivery((await on(orderId, from)).publicId, to, null);
const twoDay = (weeks = 1) => makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"], weeks });
const live = async (orderId: bigint, date: string) => {
  const r = await on(orderId, date);
  return [r.status, r.tiffinUnits, r.coversDates];
};

describe("combinedCapError", () => {
  it("allows two weeks of meals and no more", () => {
    expect(combinedCapError(14, 7, 2)).toBeNull();
    expect(combinedCapError(15, 7, 2)).toBe("A delivery can hold at most 2 weeks of meals");
  });
});

describe("moving meal deliveries", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("keeps the units however often a delivery moves", async () => {
    const o = await twoDay();
    await move(o.id, S, day(10));
    expect(await live(o.id, day(10))).toEqual(["scheduled", 4, null]);
    await move(o.id, day(10), day(14));
    expect(await live(o.id, day(14))).toEqual(["scheduled", 4, null]);
  });

  it("adds the units when two deliveries combine, and the combined one moves whole", async () => {
    const o = await twoDay();
    await move(o.id, S, day(3));
    expect(await live(o.id, day(3))).toEqual(["scheduled", 7, null]);
    expect(await db.select().from(deliveryExtraTiffins)).toEqual([]);
    expect((await on(o.id, S)).mergedIntoDeliveryId).toBe((await on(o.id, day(3))).id);
    expect(await db.select().from(deliveryMoves)).toHaveLength(1);
    await move(o.id, day(3), day(10));
    expect(await live(o.id, day(10))).toEqual(["scheduled", 7, null]);
  });

  it("refuses a third week on one delivery", async () => {
    const o = await twoDay(3);
    await move(o.id, day(3), S);
    await move(o.id, day(7), S);
    await move(o.id, day(10), S);
    expect((await on(o.id, S)).tiffinUnits).toBe(14);
    await expect(move(o.id, day(14), S)).rejects.toThrow("A delivery can hold at most 2 weeks of meals");
  });

  it("adds the dish choices together", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(S, health.dishIds);
    await releaseHealthWeek(day(3), health.dishIds);
    const o = await twoDay();
    const d0 = health.dishIds[0]!;
    await db.insert(deliveryDishPicks).values([{ deliveryId: (await on(o.id, S)).id, dishId: d0, quantity: 2 }, { deliveryId: (await on(o.id, day(3))).id, dishId: d0, quantity: 1 }]);
    await move(o.id, S, day(3));
    const picks = await db.select().from(deliveryDishPicks);
    expect(picks.map((p) => [p.deliveryId, p.quantity])).toEqual([[(await on(o.id, day(3))).id, 3]]);
  });

  it("accepts a Sunday and refuses a day the option doesn't deliver on", async () => {
    const o = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
    await expect(move(o.id, S, day(9))).rejects.toThrow("That day isn't on your plan");
    await move(o.id, S, day(7));
    expect(await live(o.id, day(7))).toEqual(["scheduled", 7, null]);
  });

  it("refuses moving part of a delivery", async () => {
    const o = await twoDay();
    await expect(rescheduleDelivery((await on(o.id, S)).publicId, day(10), null, null, 2)).rejects.toThrow("A meal delivery moves as a whole.");
  });

  it("moves a held make-up as itself, or combines it", async () => {
    const o = await twoDay();
    await move(o.id, S, day(10));
    const makeup = await on(o.id, day(10));
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, makeup.id));
    await rescheduleDelivery(makeup.publicId, day(14), null);
    expect(await live(o.id, day(14))).toEqual(["scheduled", 4, null]);
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, makeup.id));
    await rescheduleDelivery(makeup.publicId, day(3), null);
    expect(await live(o.id, day(3))).toEqual(["scheduled", 7, null]);
  });

  it("redelivers after the last delivery on a one-day option", async () => {
    const o = await makeQuantityOrder({ split: [7], weekdays: ["sun"], weeks: 2 });
    await redeliverTrip((await on(o.id, S)).publicId, null);
    expect(await live(o.id, day(14))).toEqual(["scheduled", 7, null]);
  });

  it("redelivers onto the next delivery on a two-day option, past the cap", async () => {
    const o = await twoDay();
    await db.update(deliveries).set({ tiffinUnits: 14 }).where(eq(deliveries.id, (await on(o.id, day(3))).id));
    await redeliverTrip((await on(o.id, S)).publicId, null);
    expect(await live(o.id, day(3))).toEqual(["scheduled", 18, null]);
  });

  it("keeps the units of a delivery missed while payment was unconfirmed", async () => {
    const o = await twoDay();
    await db.update(deliveries).set({ deliveryDate: day(-21) }).where(eq(deliveries.id, (await on(o.id, S)).id));
    await db.transaction((tx) => shiftMissedDeliveries(tx, o.id, null));
    expect(await live(o.id, day(7))).toEqual(["scheduled", 4, null]);
  });

  it("refuses a free extra tiffin", async () => {
    const o = await twoDay();
    const [fresh] = await db.select().from(orders).where(eq(orders.id, o.id));
    await expect(grantComplimentaryTiffin(fresh!.publicId, { date: day(7), note: "sorry", notify: false }, null)).rejects.toThrow("Free extra tiffins aren't available on meal plans");
  });

  it("moves a paused Sunday to the end of the plan", async () => {
    const o = await twoDay();
    const sunday = await on(o.id, S);
    await db.update(deliveries).set({ status: "paused" }).where(eq(deliveries.id, sunday.id));
    expect(await movePausedTiffinsToEnd(o.id, [{ deliveryPublicId: sunday.publicId, eat: S }], null)).toEqual({ moved: [S], failed: [] });
    expect(await live(o.id, day(7))).toEqual(["scheduled", 4, null]);
  });
});

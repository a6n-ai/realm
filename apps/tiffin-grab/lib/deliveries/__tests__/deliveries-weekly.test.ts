// A weekly option (one Sunday drop a week) carries the whole Sun-Sat week and moves, holds and pauses whole.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { deliveries, deliveryFrequencies, deliveryMoves, orders, payments, users } = await import("@/db/schema");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { materializeDeliveries, redeliverTrip, rescheduleDelivery, skipDelivery } = await import("../deliveries.service");
const { ordersService } = await import("@/lib/orders/orders.service");
const { pauseDays } = await import("../pause-days.service");
const { PartialWeeklyDropError } = await import("@/lib/schedule/weekly");
const { allowWeekendMeals, resetTrips } = await import("../../services/__tests__/trip-fixture");

const DEPLOYMENT = "weekly-sun-test";
const PREFIX = "wk-sun-";
const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
// Sundays far enough out that no cutoff has passed.
const SUN1 = "2030-01-06";
const SUN2 = "2030-01-13";

async function reset() {
  await resetTrips(DEPLOYMENT, PREFIX);
  await db.delete(deliveryFrequencies).where(eq(deliveryFrequencies.key, "weekly_sun_test"));
}

async function makeWeeklyOrder() {
  const snap = await loadCatalogSnapshot();
  const [freq] = await db.insert(deliveryFrequencies).values({ key: "weekly_sun_test", name: "Sunday weekly", daysPerWeek: 1, weekdays: ["sun"] }).returning();
  const plan = snap.plans.find((p) => p.key === "veg")!;
  const size = snap.mealSizes.find((m) => m.key === "small_thali") ?? snap.mealSizes.find((m) => m.planId === plan.id)!;
  const [u] = await db.insert(users).values({ email: `${PREFIX}${Math.random().toString(36).slice(2)}@test.invalid`, role: "user" }).returning();
  const [o] = await db.insert(orders).values({
    userId: u.id, planId: plan.id, mealSizeId: size.id, frequencyId: freq.id, persons: 1, mealSlots: ["lunch"], categoryCounts: { sabzi: 1 },
    eatingDays: [...WEEK], durationWeeks: 2, startDate: SUN1, tiffinCount: 14, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "140.00",
    status: "active", deploymentId: DEPLOYMENT, fullName: "Weekly Tester", addressLine: "9 Bay St", city: "Toronto", postalCode: "M5J 2T3",
  }).returning();
  await db.insert(payments).values({ orderId: o.id, amount: "140.00", method: "simulated", status: "paid" });
  await db.transaction((tx) => materializeDeliveries(tx, o));
  const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id)).orderBy(asc(deliveries.deliveryDate));
  return { order: o, rows };
}

beforeAll(async () => {
  await reset();
  await allowWeekendMeals();
});
afterAll(reset);

describe("weekly option (Sunday)", () => {
  it("materializes one 7-tiffin drop per week covering Sun-Sat", async () => {
    await reset();
    const { rows } = await makeWeeklyOrder();
    expect(rows.map((r) => [r.deliveryDate, r.tiffinUnits])).toEqual([[SUN1, 7], [SUN2, 7]]);
    expect(rows[0]!.coversDates).toEqual(["2030-01-06", "2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10", "2030-01-11", "2030-01-12"]);
    expect(rows[1]!.coversDates).toEqual(["2030-01-13", "2030-01-14", "2030-01-15", "2030-01-16", "2030-01-17", "2030-01-18", "2030-01-19"]);
  });

  it("a held drop reschedules whole onto another Sunday and covers that week", async () => {
    await reset();
    const { rows } = await makeWeeklyOrder();
    const second = rows[1]!;
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, second.id));
    const { carriedOn } = await rescheduleDelivery(second.publicId, "2030-02-03", null);
    expect(carriedOn).toBe("2030-02-03");
    const [makeup] = await db.select().from(deliveries).where(eq(deliveries.deliveryDate, "2030-02-03"));
    expect(makeup!.makeupForDeliveryId).toBe(second.id);
    expect(makeup!.tiffinUnits).toBe(7);
    expect(makeup!.coversDates).toEqual(["2030-02-03", "2030-02-04", "2030-02-05", "2030-02-06", "2030-02-07", "2030-02-08", "2030-02-09"]);
    const ledger = await db.select().from(deliveryMoves).where(eq(deliveryMoves.fromDeliveryId, second.id)).orderBy(asc(deliveryMoves.fromEatDate));
    expect(ledger.map((m) => [m.fromEatDate, m.toEatDate, m.toDeliveryId])).toEqual(
      second.coversDates!.map((d, i) => [d, makeup!.coversDates![i], makeup!.id]),
    );
  });

  it("a held weekly makeup moves its own row to the new Sunday, no makeup of a makeup", async () => {
    await reset();
    const { rows } = await makeWeeklyOrder();
    const second = rows[1]!;
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, second.id));
    await rescheduleDelivery(second.publicId, "2030-02-03", null);
    const [makeup] = await db.select().from(deliveries).where(eq(deliveries.makeupForDeliveryId, second.id));
    await db.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, makeup!.id));
    await rescheduleDelivery(makeup!.publicId, "2030-02-10", null);
    expect(await db.select().from(deliveries).where(eq(deliveries.makeupForDeliveryId, makeup!.id))).toEqual([]);
    const [moved] = await db.select().from(deliveries).where(eq(deliveries.id, makeup!.id));
    expect([moved!.deliveryDate, moved!.status, moved!.tiffinUnits]).toEqual(["2030-02-10", "scheduled", 7]);
    expect(moved!.coversDates![0]).toBe("2030-02-10");
    expect(moved!.coversDates).toHaveLength(7);
  });

  it("re-delivering a weekly drop goes after the last drop instead of merging into it", async () => {
    await reset();
    const { rows } = await makeWeeklyOrder();
    const res = await redeliverTrip(rows[0]!.publicId, 1n);
    expect(res).toEqual({ targetDate: "2030-01-20", merged: false });
    const [row] = await db.select().from(deliveries).where(eq(deliveries.makeupForDeliveryId, rows[0]!.id));
    expect(row!.coversDates![0]).toBe("2030-01-20");
    expect(row!.tiffinUnits).toBe(7);
  });

  it("changing to the same eating days leaves the weekly deliveries alone", async () => {
    await reset();
    const { order, rows } = await makeWeeklyOrder();
    await ordersService.changeEatingDays(order.publicId, [...WEEK]);
    const after = await db.select({ id: deliveries.id }).from(deliveries).where(eq(deliveries.orderId, order.id)).orderBy(asc(deliveries.deliveryDate));
    expect(after.map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it("refuses to move one tiffin of a weekly drop", async () => {
    await reset();
    const { rows } = await makeWeeklyOrder();
    await expect(rescheduleDelivery(rows[0]!.publicId, "2030-01-23", null, "2030-01-08")).rejects.toBeInstanceOf(PartialWeeklyDropError);
  });

  it("skipDelivery marks a clipped weekly drop skipped (a failed stop is never left scheduled)", async () => {
    await reset();
    const { rows } = await makeWeeklyOrder();
    await db.update(deliveries).set({ coversDates: ["2030-01-13", "2030-01-14"], tiffinUnits: 2 }).where(eq(deliveries.id, rows[1]!.id));
    await expect(skipDelivery(rows[1]!.publicId, null)).resolves.toEqual({ missedDates: ["2030-01-13", "2030-01-14"] });
    const [after] = await db.select().from(deliveries).where(eq(deliveries.id, rows[1]!.id));
    expect(after!.status).toBe("skipped");
  });

  it("refuses a partial pause, accepts a whole pause", async () => {
    await reset();
    const { order, rows } = await makeWeeklyOrder();
    await expect(pauseDays(order.publicId, ["2030-01-14"], null)).rejects.toBeInstanceOf(PartialWeeklyDropError);
    const whole = await pauseDays(order.publicId, rows[1]!.coversDates!, null);
    expect(whole.paused).toEqual(rows[1]!.coversDates);
    const [paused] = await db.select().from(deliveries).where(eq(deliveries.id, rows[1]!.id));
    expect(paused!.status).toBe("paused");
  });
});

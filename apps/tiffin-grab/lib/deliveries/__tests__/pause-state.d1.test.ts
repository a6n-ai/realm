import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import {
  CUSTOMER_PAUSED,
  HOLIDAY_DISMISSED,
  HOLIDAY_DISMISSED_NOTE,
  isCustomerPaused,
  isLapsedPause,
  isOrderFullyPaused,
  lapsedPauseDates,
} from "../pause-state.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const NOW = Date.UTC(2030, 4, 10, 12);
const FUTURE = NOW + 86_400_000;
const PAST = NOW - 86_400_000;

describe("pause-state.d1", () => {
  it("HOLIDAY_DISMISSED and CUSTOMER_PAUSED filter single-table delivery queries accurately", async () => {
    const { order, org } = await seedOrder(h.db, "active");
    const [hol] = await h.db.insert(s.holidays).values({ organizationId: org.id, date: "2030-05-11", name: "Closed" } as never).returning();
    const [custPaused, holPaused, dismissed, otherNote] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: org.id, deliveryDate: "2030-05-10", cutoffAt: FUTURE, status: "paused", holidayId: null },
      { orderId: order.id, organizationId: org.id, deliveryDate: "2030-05-11", cutoffAt: FUTURE, status: "paused", holidayId: hol!.id },
      { orderId: order.id, organizationId: org.id, deliveryDate: "2030-05-12", cutoffAt: FUTURE, status: "paused", holidayId: hol!.id },
      { orderId: order.id, organizationId: org.id, deliveryDate: "2030-05-13", cutoffAt: FUTURE, status: "scheduled", holidayId: null },
    ] as never).returning();

    await h.db.insert(s.orderActivities).values([
      { orderId: order.id, deliveryId: dismissed!.id, type: "note", note: `${HOLIDAY_DISMISSED_NOTE} 2030-05-12 not placed` },
      { orderId: order.id, deliveryId: otherNote!.id, type: "note", note: "Regular note" },
    ] as never);

    const cp = await h.db.select({ id: s.deliveries.id }).from(s.deliveries).where(and(eq(s.deliveries.orderId, order.id), CUSTOMER_PAUSED));
    expect(cp.map((r) => r.id)).toEqual([custPaused!.id]);

    const hd = await h.db.select({ id: s.deliveries.id }).from(s.deliveries).where(and(eq(s.deliveries.orderId, order.id), HOLIDAY_DISMISSED));
    expect(hd.map((r) => r.id)).toEqual([dismissed!.id]);

    expect(isCustomerPaused(custPaused!)).toBe(true);
    expect(isCustomerPaused(holPaused!)).toBe(false);
    expect(isCustomerPaused(otherNote!)).toBe(false);
  });

  it("lapsedPauseDates subtracts releasedDates, ignores range pauses, and chunks >100 orderIds", async () => {
    expect(await lapsedPauseDates(h.db, [])).toEqual(new Map());
    const { order } = await seedOrder(h.db, "active");
    await h.db.insert(s.subscriptionPauses).values([
      {
        orderId: order.id, fromDate: "2030-05-01", untilDate: "2030-05-03",
        deliveryDates: ["2030-05-01", "2030-05-02"], releasedDates: ["2030-05-01"], resumedAt: new Date(NOW),
      },
      {
        orderId: order.id, fromDate: "2030-05-04", untilDate: "2030-05-05",
        deliveryDates: null, releasedDates: [], resumedAt: new Date(NOW),
      },
    ] as never);

    const ids = [order.id, ...Array.from({ length: 105 }, (_, i) => `ord_missing_${i}`)];
    const map = await lapsedPauseDates(h.db, ids);
    expect([...(map.get(order.id) ?? [])]).toEqual(["2030-05-02"]);

    expect(isLapsedPause({ status: "skipped", deliveryDate: "2030-05-02", routeSyncedAt: null }, map.get(order.id))).toBe(true);
    expect(isLapsedPause({ status: "skipped", deliveryDate: "2030-05-02", routeSyncedAt: 123 }, map.get(order.id))).toBe(false);
    expect(isLapsedPause({ status: "skipped", deliveryDate: "2030-05-01", routeSyncedAt: null }, map.get(order.id))).toBe(false);
  });

  it("isOrderFullyPaused requires an open customer pause and no live scheduled trip from today onward", async () => {
    const a = await seedOrder(h.db, "active");
    const [hol] = await h.db.insert(s.holidays).values({ organizationId: a.org.id, date: "2030-05-12", name: "H" } as never).returning();
    const [scheduledToday, pausedAhead] = await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2030-05-10", cutoffAt: FUTURE, status: "scheduled" },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2030-05-11", cutoffAt: FUTURE, status: "paused" },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2030-05-12", cutoffAt: FUTURE, status: "paused", holidayId: hol!.id },
    ] as never).returning();

    expect(await isOrderFullyPaused(h.db, a.order.id, "2030-05-10", NOW)).toBe(false);

    // Once today's scheduled row is moved away, only pausedAhead remains live.
    await h.db.update(s.deliveries).set({ mergedIntoDeliveryId: pausedAhead!.id }).where(eq(s.deliveries.id, scheduledToday!.id));
    expect(await isOrderFullyPaused(h.db, a.order.id, "2030-05-10", NOW)).toBe(true);

    // Past-cutoff customer pause does not keep the plan fully paused.
    await h.db.update(s.deliveries).set({ cutoffAt: PAST }).where(eq(s.deliveries.id, pausedAhead!.id));
    expect(await isOrderFullyPaused(h.db, a.order.id, "2030-05-10", NOW)).toBe(false);
  });
});

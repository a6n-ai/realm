import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { getPauseLimits, getPauseLimitsForDisplay, getPauseUsage, spanDays } from "../pause-limits.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.app).values({
    defaultMaxPauses: 3,
    defaultMaxPauseDaysTotal: 10,
    defaultMaxPauseStretchDays: 5,
  } as never);
});
afterAll(async () => { await h?.close(); });

describe("pause-limits.service.d1", () => {
  it("combines duration package limits with app defaults and refuses missing orders", async () => {
    const { order } = await seedOrder(h.db, "active");
    await h.db.insert(s.durationPackages).values([
      { weeks: 11, maxPauses: 1, maxPauseDaysTotal: null, maxPauseStretchDays: 2 },
      { weeks: 12, maxPauses: 2, maxPauseDaysTotal: 6, maxPauseStretchDays: 4 },
    ] as never);

    // Explicit weeks=11 overrides maxPauses and stretch, falls back to app default for total.
    expect(await getPauseLimits(h.db, order.id, 11)).toEqual({ maxPauses: 1, maxPauseDaysTotal: 10, maxPauseStretchDays: 2 });
    expect(await getPauseLimitsForDisplay(h.db, order.id, 11)).toEqual({ maxPauses: 1, maxPauseDaysTotal: 10, maxPauseStretchDays: 2 });

    // Order's durationWeeks=12 uses package 12.
    await h.db.update(s.orders).set({ durationWeeks: 12 }).where(eq(s.orders.id, order.id));
    expect(await getPauseLimits(h.db, order.id)).toEqual({ maxPauses: 2, maxPauseDaysTotal: 6, maxPauseStretchDays: 4 });

    // No matching package falls back to app defaults.
    expect(await getPauseLimits(h.db, order.id, 99)).toEqual({ maxPauses: 3, maxPauseDaysTotal: 10, maxPauseStretchDays: 5 });

    await expect(getPauseLimits(h.db, "ord_missing")).rejects.toThrow(new ValidationError("Order not found"));
  });

  it("summarizes pause usage across day-set pauses (minus refunds) and legacy range pauses", async () => {
    const { order } = await seedOrder(h.db, "active");
    await h.db.insert(s.subscriptionPauses).values([
      {
        orderId: order.id, fromDate: "2030-06-01", untilDate: "2030-06-03",
        deliveryDates: ["2030-06-01", "2030-06-02", "2030-06-03"], releasedDates: ["2030-06-02"], resumedAt: new Date(),
      },
      {
        orderId: order.id, fromDate: "2030-06-10", untilDate: "2030-06-12",
        deliveryDates: null, releasedDates: [], resumedAt: null,
      },
    ] as never);

    expect(spanDays("2030-06-10", "2030-06-12")).toBe(3);
    expect(await getPauseUsage(h.db, order.id)).toEqual({ count: 2, daysUsed: 5, hasOpenPause: true });
  });
});

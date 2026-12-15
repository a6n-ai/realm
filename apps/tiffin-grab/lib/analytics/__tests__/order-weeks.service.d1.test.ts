import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { ZERO_ASSUMPTIONS } from "../profitability";
import { setProfitabilityAssumptions } from "../profitability-settings.d1";
import { getOrderCostReport, getOrderCostsByDay } from "../order-weeks.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("order-weeks.service.d1", () => {
  it("computes per-order weekly and daily costing with tax, refund, complimentary tiffins, cancelled-paid, and org isolation", async () => {
    const mar10 = Date.parse("2026-03-10T16:00:00Z");

    await setProfitabilityAssumptions(h.db, { ...ZERO_ASSUMPTIONS, driverCostPerTiffin: 2 });
    await h.db.insert(s.categoryCostRates).values({
      category: "sabzi_ow",
      planId: null,
      organizationId: null,
      costBase: "0.00",
      costPerTu: "3.0000",
    } as never);

    // Order 1: subtotal $100, discount $20 -> net $80, tax $10.40 -> total $90.40, tiffinCount 10.
    // Paid $90.40, refunded $22.60 (refund ex tax $20) -> earned $60 ($6/tiffin).
    // Selling/tiffin = $10, net/tiffin = $8 -> deductions/tiffin = $2.
    // 2 regular tiffins on 2026-03-10 + 1 complimentary tiffin on 2026-03-11:
    //   selling = 2 * 10 = 20, deductions = 2 * 2 = 4, revenue = 2 * 6 = 12,
    //   food = 3 * 3 = 9, driver = 3 * 2 = 6, profit = 12 - 9 - 6 = -3.
    const a1 = await seedOrder(h.db, "active");
    const orgId = a1.org.id;
    await h.db.update(s.orders).set({
      total: "90.40",
      tiffinCount: 10,
      pricingSnapshot: { subtotal: 100, taxTotal: 10.4, total: 90.4, tiffinCount: 10 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a1.order.id));
    const [pay1] = await h.db.insert(s.payments).values({
      orderId: a1.order.id,
      organizationId: orgId,
      amount: "90.40",
      status: "paid",
      method: "stripe",
      capturedAt: mar10,
      createdAt: mar10,
    } as never).returning();
    await h.db.insert(s.ledgerEntries).values({
      userId: a1.user.id,
      orderId: a1.order.id,
      paymentId: pay1!.id,
      organizationId: orgId,
      direction: "debit",
      type: "refund",
      amount: "22.60",
      createdAt: mar10,
    } as never);
    await h.db.insert(s.mealSizeItems).values({
      mealSizeId: a1.order.mealSizeId,
      name: "Sabzi",
      category: "sabzi_ow",
      planId: a1.order.planId,
      tuAmount: "1.00",
      sortOrder: 1,
    } as never);
    await h.db.insert(s.deliveries).values([
      {
        orderId: a1.order.id,
        organizationId: orgId,
        deliveryDate: "2026-03-10",
        status: "scheduled",
        optimoCompletionStatus: "success",
        cutoffAt: mar10,
        tiffinUnits: 2,
      },
      {
        orderId: a1.order.id,
        organizationId: orgId,
        deliveryDate: "2026-03-11",
        status: "scheduled",
        optimoCompletionStatus: "success",
        cutoffAt: mar10,
        tiffinUnits: 1,
        complimentaryNote: "Free",
      },
    ] as never);

    // Order 2: cancelled-but-paid ($20, 1 tiffin) on 2026-03-10 -> profit = 20 - 3 - 2 = 15
    const a2 = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      total: "20.00",
      tiffinCount: 1,
      pricingSnapshot: { subtotal: 20, taxTotal: 0, total: 20, tiffinCount: 1 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a2.order.id));
    await h.db.insert(s.payments).values({
      orderId: a2.order.id,
      organizationId: orgId,
      amount: "20.00",
      status: "simulated_paid",
      method: "cash",
      capturedAt: mar10,
      createdAt: mar10,
    } as never);
    await h.db.insert(s.mealSizeItems).values({
      mealSizeId: a2.order.mealSizeId,
      name: "Sabzi",
      category: "sabzi_ow",
      planId: a2.order.planId,
      tuAmount: "1.00",
      sortOrder: 1,
    } as never);
    await h.db.insert(s.deliveries).values({
      orderId: a2.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-10",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 1,
    } as never);

    // Other org order (must not appear)
    const other = await seedOrder(h.db, "active");
    await h.db.insert(s.mealSizeItems).values({
      mealSizeId: other.order.mealSizeId,
      name: "Sabzi",
      category: "sabzi_ow",
      planId: other.order.planId,
      tuAmount: "1.00",
      sortOrder: 1,
    } as never);
    await h.db.insert(s.deliveries).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      deliveryDate: "2026-03-10",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 1,
    } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-09", to: "2026-03-15" }, [orgId], TZ);
    const report = await getOrderCostReport(h.db, scope, "2026-03-09", "2026-03-15", mar10);
    expect(report.weeks).toHaveLength(1);
    expect(report.weeks[0]!.totals).toEqual({
      orders: 2,
      tiffins: 4,
      free: 1,
      selling: 40,
      deductions: 4,
      revenue: 32,
      food: 12,
      driver: 8,
      profit: 12,
    });
    expect(report.weeks[0]!.orders[0]).toMatchObject({
      orderPublicId: a1.order.id,
      tiffins: 3,
      free: 1,
      selling: 20,
      deductions: 4,
      revenue: 12,
      food: 9,
      driver: 6,
      profit: -3,
      unrated: false,
    });

    const byDay = await getOrderCostsByDay(h.db, scope, "2026-03-09", "2026-03-15", mar10);
    expect(byDay["2026-03-10"]).toHaveLength(2);
    expect(byDay["2026-03-11"]).toEqual([
      expect.objectContaining({ orderPublicId: a1.order.id, tiffins: 1, free: 1, selling: 0, revenue: 0, food: 3, driver: 2, profit: -5 }),
    ]);

    const empty = buildAnalyticsScope({ from: "2026-03-09", to: "2026-03-15" }, [], TZ);
    expect(await getOrderCostReport(h.db, empty, "2026-03-09", "2026-03-15", mar10)).toEqual({ weeks: [], byDay: {} });
  });
});

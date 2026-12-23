import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { ZERO_ASSUMPTIONS } from "../profitability";
import { setProfitabilityAssumptions } from "../profitability-settings.d1";
import { getProfitabilityReport } from "../profitability.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("profitability.service.d1", () => {
  it("computes earned revenue, unpaid revenue, coupons, plan discounts, food/driver costs, refunds, WP exclusion, and org isolation", async () => {
    const mar10 = Date.parse("2026-03-10T16:00:00Z");
    const now = Date.parse("2026-03-12T16:00:00Z");

    await setProfitabilityAssumptions(h.db, {
      ...ZERO_ASSUMPTIONS,
      driverCostPerTiffin: 2,
    });

    await h.db.insert(s.categoryCostRates).values({
      category: "sabzi_prof",
      planId: null,
      organizationId: null,
      costBase: "0.00",
      costPerTu: "3.0000",
    } as never);

    // Order 1 (paid with tax + coupon + plan discount + refund):
    // tiffinCount = 10; subtotal = $100, coupon = $10, planDiscount = $10 -> net = $80, tax = $10.40 -> total = $90.40.
    // Paid $90.40 -> net ex tax = $80.00. Refund $22.60 -> refund ex tax = $20.00 -> earned = $60.00 ($6/tiffin).
    // List/tiffin = $10, coupon/tiffin = $1, planDiscount/tiffin = $1.
    // 2 delivered tiffins on 2026-03-10 -> revenue = $12, listValue = $20, coupons = $2, planDiscounts = $2.
    // Food cost = 2 * $3 = $6; driver cost = 2 * $2 = $4.
    const a1 = await seedOrder(h.db, "active");
    const orgId = a1.org.id;
    const [cpn] = await h.db.insert(s.coupons).values({
      code: "PROF10",
      kind: "fixed",
      name: "Prof 10",
      valueAmount: "10.00",
    } as never).returning();
    await h.db.update(s.orders).set({
      total: "90.40",
      tiffinCount: 10,
      pricingSnapshot: { subtotal: 100, taxTotal: 10.4, total: 90.4, tiffinCount: 10 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a1.order.id));
    await h.db.insert(s.couponRedemptions).values({
      couponId: cpn!.id,
      userId: a1.user.id,
      orderId: a1.order.id,
      amountApplied: "10.00",
      organizationId: orgId,
    } as never);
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
      category: "sabzi_prof",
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
      // Complimentary tiffin on 2026-03-11: $0 revenue, $3 food + $2 driver cost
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

    // Order 2 (cancelled-but-paid, 1 delivered tiffin): $20 total, tax-free -> earned $20 ($20/tiffin).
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
      category: "sabzi_prof",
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

    // Order 3 (unpaid, 1 delivered tiffin on 2026-03-11): $15 net -> unpaidRevenue = $15
    const a3 = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      total: "15.00",
      tiffinCount: 1,
      pricingSnapshot: { subtotal: 15, taxTotal: 0, total: 15, tiffinCount: 1 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a3.order.id));
    await h.db.insert(s.mealSizeItems).values({
      mealSizeId: a3.order.mealSizeId,
      name: "Sabzi",
      category: "sabzi_prof",
      planId: a3.order.planId,
      tuAmount: "1.00",
      sortOrder: 1,
    } as never);
    await h.db.insert(s.deliveries).values({
      orderId: a3.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-11",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 1,
    } as never);

    // WP-migrated order (2 tiffins excluded + 1 addon payment)
    const wp = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      total: "0.00",
      pricingSnapshot: { wordpress: {} },
    }).where(eq(s.orders.id, wp.order.id));
    await h.db.insert(s.deliveries).values({
      orderId: wp.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-10",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 2,
    } as never);
    await h.db.insert(s.payments).values({
      orderId: wp.order.id,
      organizationId: orgId,
      amount: "10.00",
      status: "paid",
      method: "stripe",
      addonRequest: { selections: [], taxes: [], openTiffins: 0, lines: [], addonSubtotal: 10, taxTotal: 0, amountDue: 10, quotedAt: mar10 },
      capturedAt: mar10,
      createdAt: mar10,
    } as never);

    // Other org order (must not appear)
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ total: "500.00", tiffinCount: 1, pricingSnapshot: { subtotal: 500, taxTotal: 0, total: 500 } }).where(eq(s.orders.id, other.order.id));
    await h.db.insert(s.payments).values({ orderId: other.order.id, organizationId: other.org.id, amount: "500.00", status: "paid", method: "stripe", capturedAt: mar10, createdAt: mar10 } as never);
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: other.order.mealSizeId, name: "Sabzi", category: "sabzi_prof", planId: other.order.planId, tuAmount: "1.00", sortOrder: 1 } as never);
    await h.db.insert(s.deliveries).values({ orderId: other.order.id, organizationId: other.org.id, deliveryDate: "2026-03-10", status: "scheduled", optimoCompletionStatus: "success", cutoffAt: mar10, tiffinUnits: 1 } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-10", to: "2026-03-11" }, [orgId], TZ, now);
    const report = await getProfitabilityReport(h.db, { month: "2026-03", grain: "daily", now, scope });

    // Totals:
    // tiffins = 2 (a1) + 1 (a2) + 1 (a1 free) + 1 (a3 unpaid) = 5
    // earned revenue = 12 (a1) + 20 (a2) = 32
    // unpaidRevenue = 15 (a3)
    // listValue = 20 (a1) + 20 (a2) = 40; coupons = 2 (a1); planDiscounts = 2 (a1)
    // costs = 5 * ($3 food + $2 driver) = $25 -> profit = 32 - 25 = $7
    // cashCollected = totals.gross (90.40 + 20 + 10 = 120.40) - refunds (22.60) = 97.80
    expect(report.kpis).toMatchObject({
      tiffins: 5,
      revenue: 32,
      unpaidRevenue: 15,
      listValue: 40,
      coupons: 2,
      planDiscounts: 2,
      costs: 25,
      profit: 7,
      cashCollected: 97.8,
    });
    expect(report.free).toEqual({ tiffins: 1, food: 3, driver: 2, other: 0 });
    expect(report.migratedTiffinsExcluded).toBe(2);
    expect(report.migratedAddonPayments).toBe(1);

    const empty = buildAnalyticsScope({ from: "2026-03-10", to: "2026-03-11" }, [], TZ, now);
    const emptyReport = await getProfitabilityReport(h.db, { month: "2026-03", grain: "daily", now, scope: empty });
    expect(emptyReport.kpis).toMatchObject({ tiffins: 0, revenue: 0, cashCollected: 0, costs: 0, profit: 0 });
  });
});

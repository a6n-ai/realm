import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { getRevenueCohortMix, getRevenueReport } from "../revenue.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("revenue.service.d1", () => {
  it("builds revenue report KPIs, discounts (with staff codes), cohort mix, and isolates orgs", async () => {
    const mar10 = Date.parse("2026-03-10T16:00:00Z");
    const now = Date.parse("2026-03-12T16:00:00Z");

    const a1 = await seedOrder(h.db, "active");
    const [rep] = await h.db
      .insert(s.users)
      .values({ email: "rep-rev@example.com", name: "Asha", role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();
    const [cpn] = await h.db
      .insert(s.coupons)
      .values({ code: "TG-REV10", kind: "rep_code", name: "Rep 10", valueAmount: "10.00", ownerUserId: rep!.id } as never)
      .returning();

    // $100 subtotal - $10 staff discount = $90 + $11.70 tax = $101.70
    await h.db.update(s.orders).set({
      total: "101.70",
      tiffinCount: 10,
      pricingSnapshot: {
        subtotal: 100,
        taxTotal: 11.7,
        total: 101.7,
        tiffinCount: 10,
        adjustments: [{ label: "Staff discount (TG-REV10)", amount: 10 }],
      },
      createdAt: mar10 - 1000,
    }).where(eq(s.orders.id, a1.order.id));
    await h.db.insert(s.couponRedemptions).values({
      couponId: cpn!.id,
      userId: a1.user.id,
      orderId: a1.order.id,
      amountApplied: "10.00",
      organizationId: a1.org.id,
    } as never);
    const [pay1] = await h.db.insert(s.payments).values({
      orderId: a1.order.id,
      organizationId: a1.org.id,
      amount: "101.70",
      status: "paid",
      method: "stripe",
      capturedAt: mar10,
      createdAt: mar10,
    } as never).returning();
    // $20.00 refund on $101.70 payment (taxShare = 11.7/101.7, refundExTax = 20 * 90/101.7 = 17.70)
    await h.db.insert(s.ledgerEntries).values({
      userId: a1.user.id,
      orderId: a1.order.id,
      paymentId: pay1!.id,
      organizationId: a1.org.id,
      direction: "debit",
      type: "refund",
      amount: "20.00",
      createdAt: mar10,
    } as never);

    // Cancelled-but-paid trial order in same org: $30.00 tax-free
    const a2 = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({
      organizationId: a1.org.id,
      userId: a1.user.id,
      trialLength: 3,
      total: "30.00",
      tiffinCount: 3,
      pricingSnapshot: { subtotal: 30, taxTotal: 0, total: 30, tiffinCount: 3 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a2.order.id));
    await h.db.insert(s.payments).values({
      orderId: a2.order.id,
      organizationId: a1.org.id,
      amount: "30.00",
      status: "simulated_paid",
      method: "cash",
      capturedAt: mar10,
      createdAt: mar10,
    } as never);

    // Other org order (must not appear)
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ total: "500.00", pricingSnapshot: { subtotal: 500, taxTotal: 0, total: 500 } }).where(eq(s.orders.id, other.order.id));
    await h.db.insert(s.payments).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      amount: "500.00",
      status: "paid",
      method: "stripe",
      capturedAt: mar10,
      createdAt: mar10,
    } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-10", to: "2026-03-11" }, [a1.org.id], TZ, now);
    const report = await getRevenueReport(h.db, scope, now);
    expect(report.kpis).toMatchObject({
      gross: 131.7,
      netRevenue: 102.3,
      refunds: 20,
      refundsExSurcharge: 20,
      netCollected: 111.7,
      payments: 2,
      orders: 2,
      listPrice: 130,
      discounts: 10,
    });
    expect(report.discounts).toEqual([
      {
        source: "staff",
        label: "Staff discounts",
        amount: 10,
        orders: 1,
        codes: [{ name: "Asha", amount: 10, orders: 1 }],
      },
    ]);
    expect(report.byMethod).toEqual([
      { method: "Card", key: "stripe", amount: 72.3 },
      { method: "Cash", key: "cash", amount: 30 },
    ]);

    const mix = await getRevenueCohortMix(h.db, scope);
    expect(mix.totalAmount).toBe(102.3);
    expect(mix.totalCount).toBe(2);
    expect(mix.slices.find((x) => x.key === "new")).toMatchObject({ amount: 72.3, count: 1 });
    expect(mix.slices.find((x) => x.key === "trials")).toMatchObject({ amount: 30, count: 1 });
  });
});

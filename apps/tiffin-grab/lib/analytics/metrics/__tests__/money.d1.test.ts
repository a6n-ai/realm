import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../scope.d1";
import { freeTiffins, paymentsByStatus, revenueBy, revenueTotals } from "../money.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("money.d1", () => {
  it("computes revenueTotals, revenueBy, paymentsByStatus and freeTiffins with tax, refunds, cancelled-paid, and org isolation", async () => {
    // Toronto Mar 2026: Mar 1 00:00 EST = 2026-03-01T05:00:00Z; Mar 31 23:59:59.999 EDT = 2026-04-01T03:59:59.999Z
    const mar15Noon = Date.parse("2026-03-15T16:00:00Z");
    const mar16Late = Date.parse("2026-03-17T02:30:00Z"); // 22:30 EDT Mar 16 in Toronto (Mar 17 UTC)
    const now = Date.parse("2026-03-20T16:00:00Z");

    // 1) Paid order in org A: $100 subtotal + $13 tax = $113.00 total, paid $113.00 + $3.00 surcharge via stripe on Mar 15.
    //    Partial refund of $58.00 (charged basis = 5800 cents) on Mar 16 (Toronto).
    //    refundExSurcharge = 5800 * (11300 / (11300 + 300)) = 5800 * 113/116 = 5650 cents ($56.50).
    //    taxShare = 13 / 113. net payment = 11300 * (100/113) = 10000 cents ($100.00).
    //    refundExTax = 5650 * (100/113) = 5000 cents ($50.00).
    const a1 = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      total: "113.00",
      tiffinCount: 10,
      pricingSnapshot: { total: 113, taxTotal: 13, subtotal: 100, tiffinCount: 10 },
      createdAt: mar15Noon - 1000,
    }).where(eq(s.orders.id, a1.order.id));
    const [p1] = await h.db.insert(s.payments).values({
      orderId: a1.order.id,
      organizationId: a1.org.id,
      amount: "113.00",
      surchargeAmount: "3.00",
      status: "paid",
      method: "stripe",
      capturedAt: mar15Noon,
      createdAt: mar15Noon,
    } as never).returning();
    await h.db.insert(s.ledgerEntries).values({
      userId: a1.user.id,
      orderId: a1.order.id,
      paymentId: p1!.id,
      organizationId: a1.org.id,
      direction: "debit",
      type: "refund",
      amount: "58.00",
      createdAt: mar16Late,
    } as never);

    // 2) Cancelled-but-paid order in org A: $50.00 tax-free (simulated_paid) on Mar 15.
    //    Counts in gross ($50.00), net ($50.00), tax ($0.00).
    const a2 = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({
      organizationId: a1.org.id,
      userId: a1.user.id,
      total: "50.00",
      tiffinCount: 5,
      pricingSnapshot: { total: 50, taxTotal: 0, subtotal: 50, tiffinCount: 5 },
      createdAt: mar15Noon,
    }).where(eq(s.orders.id, a2.order.id));
    await h.db.insert(s.payments).values({
      orderId: a2.order.id,
      organizationId: a1.org.id,
      amount: "50.00",
      surchargeAmount: "0.00",
      status: "simulated_paid",
      method: "etransfer",
      capturedAt: mar15Noon,
      createdAt: mar15Noon,
    } as never);

    // 3) Pending payment in org A ($40.00): should appear in paymentsByStatus only, NOT in revenueTotals.
    await h.db.insert(s.payments).values({
      orderId: a1.order.id,
      organizationId: a1.org.id,
      amount: "40.00",
      status: "pending_verification",
      method: "etransfer",
      createdAt: mar15Noon,
    } as never);

    // 4) Unlinked refund in org A (counts in unlinkedRefunds) and another org B order (must NOT appear in org A).
    await h.db.insert(s.ledgerEntries).values({
      userId: a1.user.id,
      orderId: a1.order.id,
      paymentId: null,
      organizationId: a1.org.id,
      direction: "debit",
      type: "refund",
      amount: "5.00",
      createdAt: mar15Noon,
    } as never);
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      total: "999.00",
      pricingSnapshot: { total: 999, taxTotal: 0, subtotal: 999, tiffinCount: 10 },
    }).where(eq(s.orders.id, other.order.id));
    await h.db.insert(s.payments).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      amount: "999.00",
      status: "paid",
      method: "stripe",
      capturedAt: mar15Noon,
      createdAt: mar15Noon,
    } as never);

    // 5) Free tiffins on a1 (price ex tax = (113 - 13) / 10 = $10/tiffin; 2 units = $20.00)
    await h.db.insert(s.deliveries).values([
      { orderId: a1.order.id, organizationId: a1.org.id, deliveryDate: "2026-03-16", status: "scheduled", cutoffAt: mar15Noon, tiffinUnits: 2, complimentaryNote: "Sorry delay" },
      // Future free tiffin (after `now` Mar 20) must be clamped out.
      { orderId: a1.order.id, organizationId: a1.org.id, deliveryDate: "2026-03-25", status: "scheduled", cutoffAt: mar15Noon, tiffinUnits: 1, complimentaryNote: "Future" },
      // Other org free tiffin must not appear.
      { orderId: other.order.id, organizationId: other.org.id, deliveryDate: "2026-03-16", status: "scheduled", cutoffAt: mar15Noon, tiffinUnits: 3, complimentaryNote: "Other" },
    ] as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [a1.org.id], TZ, now);

    // Totals: gross = 113 + 50 = 163; net = 100 + 50 - 50 = 100; refunds = 58; refundsExTax = 50; refundsExSurcharge = 56.5;
    // tax = (163 - 56.5) - 100 = 6.5; surcharge = 3; payments = 2; unlinkedRefunds = 1; refundedWithoutLedger = 0
    expect(await revenueTotals(h.db, scope)).toEqual({
      gross: 163,
      tax: 6.5,
      net: 100,
      refunds: 58,
      refundsExTax: 50,
      refundsExSurcharge: 56.5,
      surcharge: 3,
      payments: 2,
      unlinkedRefunds: 1,
      refundedWithoutLedger: 0,
    });

    // Day buckets in Toronto timezone: Mar 16 late (02:30Z Mar 17) lands on 2026-03-16!
    expect(await revenueBy(h.db, scope, "day")).toEqual([
      { key: "2026-03-15", gross: 163, net: 150, refundsExTax: 0, refundsExSurcharge: 0, payments: 2, settledPayments: 2 },
      { key: "2026-03-16", gross: 0, net: -50, refundsExTax: 50, refundsExSurcharge: 56.5, payments: 0, settledPayments: 0 },
    ]);

    // Cohort: a1 is "new", a2 (same user, created after a1) is "renewal"
    expect(await revenueBy(h.db, scope, "cohort")).toEqual([
      { key: "new", gross: 113, net: 50, refundsExTax: 50, refundsExSurcharge: 56.5, payments: 1, settledPayments: 1 },
      { key: "renewal", gross: 50, net: 50, refundsExTax: 0, refundsExSurcharge: 0, payments: 1, settledPayments: 1 },
    ]);

    const byStatus = await paymentsByStatus(h.db, scope);
    expect(Object.fromEntries(byStatus.map((r) => [r.status, { count: r.count, amount: r.amount }]))).toEqual({
      paid: { count: 1, amount: 113 },
      simulated_paid: { count: 1, amount: 50 },
      pending_verification: { count: 1, amount: 40 },
    });

    expect(await freeTiffins(h.db, scope, now)).toEqual({
      count: 2,
      orders: 1,
      valued: 2,
      notValued: 0,
      amount: 20,
      byReason: [{ reason: "Sorry delay", count: 2, amount: 20 }],
    });

    // Empty org scope fails closed
    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ, now);
    expect(await revenueTotals(h.db, empty)).toMatchObject({ gross: 0, net: 0, payments: 0 });
    expect(await revenueBy(h.db, empty, "day")).toEqual([]);
    expect(await paymentsByStatus(h.db, empty)).toEqual([]);
    expect(await freeTiffins(h.db, empty, now)).toMatchObject({ count: 0, amount: 0 });
  });
});

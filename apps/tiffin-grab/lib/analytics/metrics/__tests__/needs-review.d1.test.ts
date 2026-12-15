import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../scope.d1";
import { needsReviewRows } from "../needs-review.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("needs-review.d1", () => {
  it("flags cancelled_paid, paid_ne_total, partly_refunded, refunded_no_ledger and enforces org scope", async () => {
    const at = Date.parse("2026-03-15T16:00:00Z");

    // 1) Cancelled but money kept ($113 paid, $113 snapshot total, no refund)
    const cancelledPaid = await seedOrder(h.db, "cancelled");
    const orgId = cancelledPaid.org.id;
    await h.db.update(s.orders).set({
      total: "113.00",
      pricingSnapshot: { total: 113, taxTotal: 13 },
      createdAt: at,
    }).where(eq(s.orders.id, cancelledPaid.order.id));
    await h.db.insert(s.payments).values({
      orderId: cancelledPaid.order.id,
      organizationId: orgId,
      amount: "113.00",
      status: "paid",
      method: "stripe",
      capturedAt: at,
      createdAt: at,
    } as never);

    // 2) Partly refunded + paid_ne_total: $100 paid (+ $0 surcharge) on $80 total, $20 refunded -> kept = $80, paid - total = +20
    const partial = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      userId: cancelledPaid.user.id,
      total: "80.00",
      pricingSnapshot: { total: 80, taxTotal: 0 },
      createdAt: at + 1,
    }).where(eq(s.orders.id, partial.order.id));
    const [p2] = await h.db.insert(s.payments).values({
      orderId: partial.order.id,
      organizationId: orgId,
      amount: "100.00",
      surchargeAmount: "0.00",
      status: "paid",
      method: "stripe",
      capturedAt: at,
      createdAt: at,
    } as never).returning();
    await h.db.insert(s.ledgerEntries).values({
      userId: cancelledPaid.user.id,
      orderId: partial.order.id,
      paymentId: p2!.id,
      organizationId: orgId,
      direction: "debit",
      type: "refund",
      amount: "20.00",
      createdAt: at,
    } as never);

    // 3) Refunded payment with no ledger refund
    const noLedger = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      userId: cancelledPaid.user.id,
      total: "50.00",
      pricingSnapshot: { total: 50, taxTotal: 0 },
      createdAt: at + 2,
    }).where(eq(s.orders.id, noLedger.order.id));
    await h.db.insert(s.payments).values({
      orderId: noLedger.order.id,
      organizationId: orgId,
      amount: "50.00",
      status: "refunded",
      method: "stripe",
      capturedAt: at,
      createdAt: at,
    } as never);

    // 4) Clean order (must NOT appear) and other org cancelled-paid order (must NOT appear)
    const clean = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      userId: cancelledPaid.user.id,
      total: "50.00",
      pricingSnapshot: { total: 50, taxTotal: 0 },
    }).where(eq(s.orders.id, clean.order.id));
    await h.db.insert(s.payments).values({
      orderId: clean.order.id,
      organizationId: orgId,
      amount: "50.00",
      status: "paid",
      method: "stripe",
      capturedAt: at,
      createdAt: at,
    } as never);

    const other = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({ pricingSnapshot: { total: 50 } }).where(eq(s.orders.id, other.order.id));
    await h.db.insert(s.payments).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      amount: "50.00",
      status: "paid",
      method: "stripe",
      capturedAt: at,
      createdAt: at,
    } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [orgId], TZ);
    const rows = await needsReviewRows(h.db, scope);
    expect(rows.map((r) => ({ id: r.orderPublicId, paid: r.paid, total: r.total, diff: r.diff, kept: r.kept, reasons: r.reasons }))).toEqual([
      { id: noLedger.order.id, paid: 50, total: 50, diff: -50, kept: 0, reasons: ["refunded_no_ledger"] },
      { id: partial.order.id, paid: 100, total: 80, diff: 20, kept: 80, reasons: ["paid_ne_total", "partly_refunded"] },
      { id: cancelledPaid.order.id, paid: 113, total: 113, diff: 0, kept: 113, reasons: ["cancelled_paid"] },
    ]);

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(await needsReviewRows(h.db, empty)).toEqual([]);
  });
});

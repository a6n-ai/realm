import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { loadReceipt, planCountLabel } from "../receipt.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.app).values({ timezone: "America/Toronto", currency: "CAD" } as never);
  await h.db.insert(s.organization).values({ name: "Default HQ", clientCode: "TG", address: "130 Westmore Dr, Toronto", isDefaultLocation: true } as never);
});
afterAll(async () => { await h?.close(); });

const NOW = 1_800_000_000_000;

describe("planCountLabel", () => {
  it("formats meal vs tiffin counts", () => {
    expect(planCountLabel({ tiffins: 28, unit: "meal" })).toBe("28 meals");
    expect(planCountLabel({ tiffins: 1, unit: "meal" })).toBe("1 meal");
    expect(planCountLabel({ tiffins: 20, unit: "tiffin" })).toBe("20 tiffins");
  });
});

describe("loadReceipt", () => {
  it("builds receipt from snapshot, payments, ledger refunds in dollars, deliveries and settings", async () => {
    const a = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      total: "203.40",
      addressUnit: "Apt 4B",
      pricingSnapshot: {
        lineItems: [{ label: "20 tiffins", amount: 200 }],
        adjustments: [{ label: "Coupon SAVE10", amount: 20 }],
        taxLines: [{ name: "HST", ratePct: 13, amount: 23.4 }],
        taxTotal: 23.4,
        tiffinCount: 20,
        perTiffinPrice: 10,
        subtotal: 200,
        total: 203.4,
        paymentMethodId: "stripe",
      },
    } as never).where(eq(s.orders.id, a.order.id));
    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-21", cutoffAt: NOW },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-25", cutoffAt: NOW + 1000 },
    ] as never);

    const [pPaid] = await h.db.insert(s.payments).values({
      orderId: a.order.id, status: "paid", method: "stripe", amount: "203.40", surchargeAmount: "5.50",
      cardBrand: "visa", cardLast4: "4242", providerRef: "pi_123", capturedAt: NOW - 2000, createdAt: NOW - 3000,
    } as never).returning();
    await h.db.insert(s.payments).values([
      { orderId: a.order.id, status: "awaiting_payment", method: "etransfer", amount: "50.00", createdAt: NOW - 1000 },
      { orderId: a.order.id, status: "rejected", method: "etransfer", amount: "50.00", createdAt: NOW - 500 },
    ] as never);
    // Partial ledger refund of $10.00 (stored as 1000 cents)
    await h.db.insert(s.ledgerEntries).values({
      userId: a.user.id, orderId: a.order.id, paymentId: pPaid!.id, direction: "debit", type: "refund", amount: "10.00",
    } as never);

    const r = await loadReceipt(h.db, a.order.id, { now: NOW, visible: [a.org.id] });
    expect(r).not.toBeNull();
    expect(r!).toMatchObject({
      orderPublicId: a.order.id,
      code: a.order.deploymentId,
      currency: "CAD",
      timezone: "America/Toronto",
      business: { name: "TiffinGrab", address: "130 Westmore Dr, Toronto", brand: "tiffingrab" },
      customer: { name: "Test", email: a.user.email, address: "Apt 4B - 1 Main, Calgary, T2T2T2" },
      plan: { startDate: "2026-12-21", lastDate: "2026-12-25", weeks: 4, tiffins: 20, unit: "tiffin" },
      lines: [{ label: "20 tiffins", amount: 200 }, { label: "Coupon SAVE10", amount: -20 }],
      taxLines: [{ label: "HST 13%", amount: 23.4 }],
      orderTotal: 203.4,
      cardFees: 5.5,
      paid: 208.9,
      refunded: 10,
      balanceDue: 0,
    });
    expect(r!.payments).toEqual([
      { date: NOW - 2000, method: "Visa ••4242", card: true, reference: "pi_123", amount: 208.9, cardFee: 5.5, refunded: 10, status: "paid" },
    ]);

    // Missing or hidden order returns null
    expect(await loadReceipt(h.db, "ord_missing", { now: NOW, visible: "all" })).toBeNull();
    expect(await loadReceipt(h.db, a.order.id, { now: NOW, visible: [] })).toBeNull();
    expect(await loadReceipt(h.db, a.order.id, { now: NOW, visible: ["org_other"] })).toBeNull();
  });

  it("handles HealthGrab meal plans, WordPress imports, and cancelled orders", async () => {
    const b = await seedOrder(h.db, "cancelled");
    const [healthPlan] = await h.db.insert(s.plans).values({ key: `hp_${Date.now()}`, name: "Lean", planType: "healthy" } as never).returning();
    await h.db.update(s.orders).set({
      planId: healthPlan!.id,
      ordering: "quantity",
      unitsPerDelivery: [3, 4],
      deploymentId: `wc-${Date.now()}`,
      total: "150.00",
      pricingSnapshot: {},
    } as never).where(eq(s.orders.id, b.order.id));

    const r = await loadReceipt(h.db, b.order.id, { now: NOW, visible: "all" });
    expect(r).toMatchObject({
      business: { name: "HealthGrab", brand: "healthgrab" },
      plan: { unit: "meal", lastDate: null },
      lines: [{ label: "Size plan", amount: 150 }],
      taxLines: [],
      paid: 150,
      balanceDue: 0,
    });
    expect(r!.payments[0]).toMatchObject({ method: "Paid on our previous website", amount: 150, status: "paid" });
  });
});

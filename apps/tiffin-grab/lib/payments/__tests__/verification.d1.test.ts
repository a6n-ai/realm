import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { parsePaymentConfig } from "@foundry/payments";
import * as s from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { balance, creditCoins, reserveCoinRedemption } from "@/lib/wallet/wallet.d1";
import {
  claimPayment,
  getClaimPaymentContextForOrder,
  refundOrder,
  rejectPayment,
  updatePaymentReference,
  verifyPayment,
  type VerifyDeps,
} from "../verification.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

function deps(over: Partial<VerifyDeps> = {}): VerifyDeps {
  return {
    start: {
      foodCategory: async () => "indian",
      startDateFor: async (_db, o) => o.startDate,
      assertStartable: async () => {},
      scheduleDeliveries: vi.fn(async () => {}),
      flag: vi.fn(async () => {}),
    },
    loadCoupon: async () => null,
    awardConfigs: async () => ({
      coins: { pct: 2.5, cap: null, rate: 0.01, currency: "CAD" },
      referral: { mode: "flat", referrerValue: 0, friendValue: 0, maxPerReferrer: null, rate: null, walletCap: null },
    }),
    shiftMissedDeliveries: vi.fn(async () => {}),
    notifyApproved: vi.fn(async () => {}),
    ...over,
  };
}

describe("verification.d1", () => {
  it("scopes verifyPayment to visible orgs, prevents double approval on concurrent clicks, and stamps actorId", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [staff] = await h.db
      .insert(s.users)
      .values({ email: `ver_staff_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();

    await creditCoins(h.db, { userId: a.user.id, coins: 300, eventType: "manual_adjustment", sourceType: "adjustment", sourceId: `seed_${a.user.id}`, memo: "seed", cap: null });
    await reserveCoinRedemption(h.db, { userId: a.user.id, coins: 100, currencyValue: 1, orderId: a.order.id });
    await h.db.update(s.orders).set({ pricingSnapshot: { taxTotal: 0, pendingCoinRedemption: { coins: 100, amount: 1 } } } as never).where(eq(s.orders.id, a.order.id));

    const [pay] = await h.db
      .insert(s.payments)
      .values({ orderId: a.order.id, organizationId: a.org.id, method: "etransfer", status: "pending_verification", amount: "200.00", surchargeAmount: "0.00" } as never)
      .returning();

    // Empty or hidden org fails closed
    await expect(verifyPayment(h.db, [], pay!.id, deps(), { actorId: staff!.id })).rejects.toThrow("Payment not found");
    await expect(verifyPayment(h.db, [b.org.id], pay!.id, deps(), { actorId: staff!.id })).rejects.toThrow("Payment not found");

    const d = deps();
    const out = await Promise.all([
      verifyPayment(h.db, [a.org.id], pay!.id, d, { actorId: staff!.id }),
      verifyPayment(h.db, [a.org.id], pay!.id, d, { actorId: staff!.id }),
      verifyPayment(h.db, [a.org.id], pay!.id, d, { actorId: staff!.id }),
    ]);
    expect(out.filter((r) => r.captured)).toHaveLength(1);
    expect(out.some((r) => r.complete)).toBe(true);

    const ledgerRows = await h.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.paymentId, pay!.id));
    expect(ledgerRows).toHaveLength(1);
    const verifiedActs = (await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, a.order.id))).filter((x) => x.type === "payment_verified");
    expect(verifiedActs).toHaveLength(1);
    expect(verifiedActs[0]!.createdBy).toBe(staff!.id);

    // 300 - 100 spent + 500 earned = 700
    expect(await balance(h.db, a.user.id)).toBe(700);
  });

  it("commits Stripe Tax once on manual payment capture and logs a note on failure", async () => {
    const a = await seedOrder(h.db, "active");
    const [staff] = await h.db
      .insert(s.users)
      .values({ email: `tax_staff_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();
    const [pay] = await h.db
      .insert(s.payments)
      .values({
        orderId: a.order.id, organizationId: a.org.id, method: "cash", status: "awaiting_payment", amount: "50.00",
        taxSource: "stripe", taxCalculationId: "taxcalc_123",
      } as never)
      .returning();

    const commitTax = vi.fn().mockRejectedValueOnce(new Error("stripe down"));
    const res = await verifyPayment(h.db, [a.org.id], pay!.id, deps(), { actorId: staff!.id, commitTax });
    expect(res.captured).toBe(true);
    expect(commitTax).toHaveBeenCalledWith("taxcalc_123", pay!.id);
    const notes = (await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, a.order.id))).filter((x) => x.type === "note");
    expect(notes.some((n) => n.note === "Stripe Tax commit failed — retry from Payments → Stripe")).toBe(true);
  });

  it("supports claim, reject, reference update, and refundOrder with visibility scoping", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [staff] = await h.db
      .insert(s.users)
      .values({ email: `flow_staff_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();
    const [pay] = await h.db
      .insert(s.payments)
      .values({ orderId: a.order.id, organizationId: a.org.id, method: "etransfer", status: "awaiting_payment", amount: "100.00" } as never)
      .returning();

    const cfg = parsePaymentConfig({ methods: [{ id: "etransfer", kind: "manual", label: "e-Transfer", enabled: true, payeeHandle: "pay@example.com", taxes: [] }] });

    expect(await getClaimPaymentContextForOrder(h.db, { kind: "staff", userId: staff!.id, visible: [b.org.id] }, a.order.id, cfg)).toBeNull();
    const ctx = await getClaimPaymentContextForOrder(h.db, { kind: "customer", userId: a.user.id }, a.order.id, cfg);
    expect(ctx?.paymentPublicId).toBe(pay!.id);

    await claimPayment(h.db, { kind: "customer", userId: a.user.id }, pay!.id, { reference: "ET-111" }, cfg, { now: 1_800_000_001_000 });
    await expect(rejectPayment(h.db, { kind: "staff", userId: staff!.id, visible: [b.org.id] }, pay!.id, "Wrong amount")).rejects.toThrow("Payment not found");
    await rejectPayment(h.db, { kind: "staff", userId: staff!.id, visible: [a.org.id] }, pay!.id, "Wrong amount");

    // Reclaim after rejection, fix reference, approve, then refund
    await claimPayment(h.db, { kind: "customer", userId: a.user.id }, pay!.id, { reference: "ET-222" }, cfg, { now: 1_800_000_002_000 });
    await updatePaymentReference(h.db, { kind: "staff", userId: staff!.id, visible: [a.org.id] }, pay!.id, "ET-333");
    await verifyPayment(h.db, [a.org.id], pay!.id, deps(), { actorId: staff!.id });

    await expect(refundOrder(h.db, a.order.id, [b.org.id], { orderNotice: async () => {} }, { actorId: staff!.id })).rejects.toThrow("Order not found");
    await refundOrder(h.db, a.order.id, [a.org.id], { orderNotice: async () => {} }, { actorId: staff!.id });
    const [after] = await h.db.select().from(s.payments).where(eq(s.payments.id, pay!.id));
    expect(after!.status).toBe("refunded");
  });
});

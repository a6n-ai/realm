import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { myBillsPage, myCouponTotals, myCouponsPage, myMoneyLedgerPage } from "../customer-finances.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("customer-finances.service.d1", () => {
  it("scopes bills, ledger, coupons, and coupon totals (cents -> dollars) to userId", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const now = Date.UTC(2026, 11, 20);
    await h.db.insert(s.deliveries).values({
      orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-25", cutoffAt: now, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
    } as never);
    const [pay] = await h.db.insert(s.payments).values({
      orderId: a.order.id, status: "awaiting_payment", method: "stripe", amount: "200.00", expiresAt: now + 3_600_000,
    } as never).returning();
    await h.db.insert(s.ledgerEntries).values({
      userId: a.user.id, orderId: a.order.id, paymentId: pay!.id, direction: "credit", type: "payment", amount: "200.00", createdAt: now,
    } as never);
    const [cp] = await h.db.insert(s.coupons).values({ code: `REP_${a.order.id}`, kind: "rep_daily", name: "Rep", valueAmount: "10.00" } as never).returning();
    await h.db.insert(s.couponRedemptions).values({ couponId: cp!.id, userId: a.user.id, orderId: a.order.id, amountApplied: "10.50", createdAt: now } as never);
    await h.db.insert(s.couponRedemptions).values({ couponId: cp!.id, userId: b.user.id, orderId: b.order.id, amountApplied: "99.00", createdAt: now } as never);

    const bills = await myBillsPage(h.db, a.user.id, { page: 0, size: 10 }, now);
    expect(bills.total).toBe(1);
    expect(bills.items[0]!.lastDeliveryDate).toBe("2026-12-25");
    expect(bills.items[0]!.payments[0]!.cardPayable).toBe(true);

    const ledger = await myMoneyLedgerPage(h.db, a.user.id, undefined, { page: 0, size: 10 });
    expect(ledger.total).toBe(1);
    expect(ledger.items[0]!.amount).toBe("200.00");

    const coupons = await myCouponsPage(h.db, a.user.id, { page: 0, size: 10 });
    expect(coupons.items[0]).toMatchObject({ code: null, name: "Staff discount", saved: "10.50" });

    expect(await myCouponTotals(h.db, a.user.id)).toEqual({ uses: 1, saved: "10.50", lastUsedAt: now });
  });
});

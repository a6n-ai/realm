import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { balance, commitCoinRedemption, creditCoins } from "@/lib/wallet/wallet.d1";
import { redeemCoupon } from "@/lib/coupons/coupon-redeem.d1";
import { refundOrder } from "../reward-reversal.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const fx = { orderNotice: vi.fn(async () => {}) };

async function paidOrder() {
  const s = await seedOrder(h.db, "active");
  const [pay] = await h.db.insert(schema.payments).values({ orderId: s.order.id, organizationId: s.org.id, method: "cash", status: "paid", amount: "200.00", surchargeAmount: "0.00" } as never).returning();
  await creditCoins(h.db, { userId: s.user.id, coins: 500, eventType: "manual_adjustment", sourceType: "adjustment", sourceId: `s${Math.random()}`, memo: "seed", cap: null });
  await creditCoins(h.db, { userId: s.user.id, coins: 100, eventType: "order_activated", sourceType: "order", sourceId: s.order.id, orderId: s.order.id, memo: "earn", cap: null });
  await commitCoinRedemption(h.db, { userId: s.user.id, coins: 200, currencyValue: 2, orderId: s.order.id });
  const [cp] = await h.db.insert(schema.coupons).values({ code: `R${Math.random().toString(36).slice(2, 8)}`, kind: "fixed", name: "t", maxPerUser: 1 } as never).returning();
  await redeemCoupon(h.db, { coupon: cp as never, userId: s.user.id, orderId: s.order.id, amountApplied: 5, deferredSettlement: true });
  return { ...s, pay: pay!, cp: cp! };
}

describe("refundOrder", () => {
  it("refunds once: ledger refund in full, payment refunded, earned coins taken back, spent coins and coupon returned", async () => {
    const { order, user, pay, cp } = await paidOrder();
    expect(await balance(h.db, user.id)).toBe(400);
    await Promise.all([refundOrder(h.db, order.id, "all", fx), refundOrder(h.db, order.id, "all", fx).catch(() => {})]);
    await refundOrder(h.db, order.id, "all", fx);
    expect(await n(`select count(*) n from payments where id = '${pay.id}' and status = 'refunded'`)).toBe(1);
    expect(await n(`select coalesce(sum(amount), 0) n from ledger_entries where payment_id = '${pay.id}' and type = 'refund'`)).toBe(20000);
    expect(await balance(h.db, user.id)).toBe(500);
    expect(await n(`select redemption_count n from coupons where id = '${cp.id}'`)).toBe(0);
    expect(await n(`select count(*) n from order_activities where order_id = '${order.id}' and type = 'payment_refunded'`)).toBe(1);
  });

  it("a card-paid order is refused: Stripe returns that money, not this path", async () => {
    const { order, pay } = await paidOrder();
    await h.d1.exec(`update payments set method = 'stripe' where id = '${pay.id}'`);
    await expect(refundOrder(h.db, order.id, "all", fx)).rejects.toThrow("refund it in Stripe");
    expect((await h.d1.prepare(`select status s from payments where id = '${pay.id}'`).first<{ s: string }>())!.s).toBe("paid");
  });

  it("an order with no settled payment is refused", async () => {
    const { order } = await seedOrder(h.db, "pending");
    await expect(refundOrder(h.db, order.id, "all", fx)).rejects.toThrow("no settled payment");
  });

  it("another client's staff reads the order as missing, and the refund activity names who did it", async () => {
    const { order, user, pay } = await paidOrder();
    await expect(refundOrder(h.db, order.id, ["org_other"], fx)).rejects.toThrow("Order not found");
    await expect(refundOrder(h.db, order.id, [], fx)).rejects.toThrow("Order not found");
    await refundOrder(h.db, order.id, [order.organizationId!], fx, { actorId: user.id });
    const row = await h.d1.prepare(`select created_by b from order_activities where order_id = '${order.id}' and type = 'payment_refunded'`).first<{ b: string }>();
    expect(row?.b).toBe(user.id);
    expect((await h.d1.prepare(`select status st from payments where id = '${pay.id}'`).first<{ st: string }>())?.st).toBe("refunded");
  });
});

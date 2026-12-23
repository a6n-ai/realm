import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { balance, creditCoins, reserveCoinRedemption } from "@/lib/wallet/wallet.d1";
import { verifyPayment, VERIFY_STEPS, type VerifyDeps } from "../verify.d1";
import { paymentsMissingEffects } from "../settle.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;

function deps(over: Partial<VerifyDeps> = {}) {
  const d = {
    start: {
      foodCategory: async () => "indian",
      startDateFor: async (_db: unknown, o: { startDate: string }) => o.startDate,
      assertStartable: async () => {},
      scheduleDeliveries: vi.fn(async () => {}),
      flag: vi.fn(async () => {}),
    },
    loadCoupon: async (db: typeof h.db, id: string) => {
      const [c] = await db.select().from(schema.coupons).where((await import("drizzle-orm")).eq(schema.coupons.id, id));
      return c ? ({ id: c.id, code: c.code, kind: c.kind, maxRedemptions: c.maxRedemptions, maxPerUser: c.maxPerUser, ownerUserId: c.ownerUserId, istDate: c.istDate }) : null;
    },
    awardConfigs: async () => ({
      coins: { pct: 2.5, cap: null, rate: 0.01, currency: "CAD" },
      referral: { mode: "flat" as const, referrerValue: 0, friendValue: 0, maxPerReferrer: null, rate: null, walletCap: null },
    }),
    shiftMissedDeliveries: vi.fn(async () => {}),
    notifyApproved: vi.fn(async () => {}),
    ...over,
  } as unknown as VerifyDeps & { shiftMissedDeliveries: ReturnType<typeof vi.fn>; notifyApproved: ReturnType<typeof vi.fn>; start: { scheduleDeliveries: ReturnType<typeof vi.fn> } };
  return d;
}

async function seedPaying(snapshot: Record<string, unknown> = {}, method: "stripe" | "cash" = "stripe") {
  const { order, user, org } = await seedOrder(h.db, "pending");
  await h.d1.exec(`update orders set pricing_snapshot = '${JSON.stringify(snapshot)}' where id = '${order.id}'`);
  const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, organizationId: org.id, method, status: method === "stripe" ? "awaiting_payment" : "pending_verification", amount: "200.00", surchargeAmount: "0.00" } as never).returning();
  return { order, user, pay: pay! };
}

describe("verifyPayment on D1", () => {
  it("five concurrent verifies: one capture, every effect once, order active, coins earned, notice sent once", async () => {
    const { order, user, pay } = await seedPaying();
    const d = deps();
    const out = await Promise.all(Array.from({ length: 5 }, () => verifyPayment(h.db, pay.id, d, { fromProvider: true })));
    expect(out.filter((r) => r.captured)).toHaveLength(1);
    expect(out.filter((r) => r.complete).length).toBeGreaterThanOrEqual(1);
    expect(await n(`select count(*) n from orders where id = '${order.id}' and status = 'active'`)).toBe(1);
    expect(d.start.scheduleDeliveries).toHaveBeenCalledTimes(1);
    expect(d.notifyApproved).toHaveBeenCalledTimes(1);
    expect(d.shiftMissedDeliveries).toHaveBeenCalledTimes(1);
    expect(await balance(h.db, user.id)).toBe(500);
    expect(await n(`select count(*) n from ledger_entries where payment_id = '${pay.id}' and type = 'payment'`)).toBe(1);
  });

  it("pending coupon and coin redemptions settle once and leave the snapshot clean", async () => {
    const [cp] = await h.db.insert(schema.coupons).values({ code: `V${Math.random().toString(36).slice(2, 8)}`, kind: "fixed", name: "t", maxRedemptions: 1 } as never).returning();
    const { order, user, pay } = await seedPaying({ pendingRedemptions: [{ couponPublicId: cp!.id, code: cp!.code, amount: 10 }], pendingCoinRedemption: { coins: 200, amount: 2 } });
    await creditCoins(h.db, { userId: user.id, coins: 500, eventType: "manual_adjustment", sourceType: "adjustment", sourceId: `s${Math.random()}`, memo: "seed", cap: null });
    await reserveCoinRedemption(h.db, { userId: user.id, coins: 200, currencyValue: 2, orderId: order.id });
    const d = deps();
    await Promise.all([verifyPayment(h.db, pay.id, d, { fromProvider: true }), verifyPayment(h.db, pay.id, d, { fromProvider: true })]);
    await verifyPayment(h.db, pay.id, d, { fromProvider: true });
    expect(await n(`select redemption_count n from coupons where id = '${cp!.id}'`)).toBe(1);
    expect(await n(`select count(*) n from wallet_ledger where order_id = '${order.id}' and source_type = 'redemption' and reserved_until is null`)).toBe(1);
    expect(await n(`select count(*) n from orders where id = '${order.id}' and json_extract(pricing_snapshot, '$.pendingRedemptions') is null and json_extract(pricing_snapshot, '$.pendingCoinRedemption') is null`)).toBe(1);
  });

  it("a step that fails leaves the payment captured and the retry finishes without repeating finished steps", async () => {
    const { order, pay } = await seedPaying();
    const d = deps({ notifyApproved: vi.fn().mockRejectedValueOnce(new Error("relay down")) });
    await expect(verifyPayment(h.db, pay.id, d, { fromProvider: true })).rejects.toThrow("relay down");
    expect(await n(`select count(*) n from payments where id = '${pay.id}' and status = 'paid'`)).toBe(1);
    expect(d.start.scheduleDeliveries).toHaveBeenCalledTimes(1);
    const again = await verifyPayment(h.db, pay.id, d, { fromProvider: true });
    expect(again).toEqual({ captured: false, complete: true });
    expect(d.start.scheduleDeliveries).toHaveBeenCalledTimes(1);
    expect(d.notifyApproved).toHaveBeenCalledTimes(2);
    expect(await n(`select count(*) n from orders where id = '${order.id}' and status = 'active'`)).toBe(1);
  });

  it("the repair sweep lists a captured payment whose steps never finished", async () => {
    const { pay } = await seedPaying();
    const d = deps({ notifyApproved: vi.fn().mockRejectedValue(new Error("down")) });
    await expect(verifyPayment(h.db, pay.id, d, { fromProvider: true })).rejects.toThrow();
    await h.d1.exec(`update payments set captured_at = ${Date.now() - 600_000} where id = '${pay.id}'`);
    expect(await paymentsMissingEffects(h.db, VERIFY_STEPS)).toContain(pay.id);
  });

  it("a card payment on a WordPress-imported pending order captures but leaves the order for staff to start", async () => {
    const { order, pay } = await seedPaying();
    await h.d1.exec(`update orders set deployment_id = 'wc-9001' where id = '${order.id}'`);
    const d = deps();
    await verifyPayment(h.db, pay.id, d, { fromProvider: true });
    expect(await n(`select count(*) n from orders where id = '${order.id}' and status = 'pending'`)).toBe(1);
    expect(d.start.scheduleDeliveries).not.toHaveBeenCalled();
    expect(await n(`select count(*) n from payments where id = '${pay.id}' and status = 'paid'`)).toBe(1);
  });

  it("a manual payment by cash does not start the order and a card needs the provider", async () => {
    const { order, pay } = await seedPaying({}, "cash");
    await verifyPayment(h.db, pay.id, deps(), {});
    expect(await n(`select count(*) n from orders where id = '${order.id}' and status = 'pending'`)).toBe(1);
    const card = await seedPaying();
    await expect(verifyPayment(h.db, card.pay.id, deps(), {})).rejects.toThrow("Card payments settle automatically");
  });
});

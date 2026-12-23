import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import {
  awardOrderCoins, balance, commitCoinRedemption, creditCoins, recollectLapsedCoins, reserveCoinRedemption,
  reverseCoinAward, reverseCoinRedemption, settleCoinReservation,
} from "../wallet.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const grant = (userId: string, coins: number, key = Math.random().toString(36)) =>
  creditCoins(h.db, { userId, coins, eventType: "manual_adjustment", sourceType: "adjustment", sourceId: key, memo: "seed", cap: null });
const fresh = async () => {
  const { order, user } = await seedOrder(h.db, "pending");
  return { order, user, orderId: order.id, userId: user.id };
};

describe("spending", () => {
  it("five concurrent spends of the whole balance on five orders: balance never goes negative, at most one wins", async () => {
    const { userId } = await fresh();
    await grant(userId, 100);
    const orders = await Promise.all(Array.from({ length: 5 }, () => seedOrder(h.db, "pending")));
    const out = await Promise.allSettled(orders.map((o) => commitCoinRedemption(h.db, { userId, coins: 100, currencyValue: 1, orderId: o.order.id })));
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await balance(h.db, userId)).toBe(0);
  });

  it("one order cannot be redeemed twice, even concurrently; the discount row is written once", async () => {
    const { userId, orderId } = await fresh();
    await grant(userId, 500);
    const out = await Promise.allSettled([1, 2, 3].map(() => commitCoinRedemption(h.db, { userId, coins: 100, currencyValue: 2.5, orderId })));
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await balance(h.db, userId)).toBe(400);
    expect(await n(`select count(*) n from ledger_entries where order_id = '${orderId}' and type = 'discount' and amount = 250`)).toBe(1);
  });

  it("insufficient coins is a clear error and writes nothing", async () => {
    const { userId, orderId } = await fresh();
    await grant(userId, 10);
    await expect(commitCoinRedemption(h.db, { userId, coins: 50, currencyValue: 1, orderId })).rejects.toThrow("insufficient coins");
    expect(await n(`select count(*) n from wallet_ledger where order_id = '${orderId}'`)).toBe(0);
    expect(await n(`select count(*) n from ledger_entries where order_id = '${orderId}'`)).toBe(0);
  });
});

describe("holds", () => {
  it("a hold counts against the balance, settles once, and a replay reads none", async () => {
    const { userId, orderId } = await fresh();
    await grant(userId, 100);
    await reserveCoinRedemption(h.db, { userId, coins: 60, currencyValue: 1, orderId });
    expect(await balance(h.db, userId)).toBe(40);
    const [a, b] = await Promise.all([settleCoinReservation(h.db, { userId, orderId }), settleCoinReservation(h.db, { userId, orderId })]);
    expect([a.status, b.status].sort()).toEqual(["none", "settled"]);
    expect(await balance(h.db, userId)).toBe(40);
  });

  it("a lapsed hold frees the coins, settles as expired, and recollect takes them again once", async () => {
    const { userId, orderId, order } = await fresh();
    await grant(userId, 100);
    const t0 = Date.now() - 10_000;
    await reserveCoinRedemption(h.db, { userId, coins: 60, currencyValue: 1, orderId, ttlMs: 1000, now: t0 });
    expect(await balance(h.db, userId)).toBe(100);
    expect(await settleCoinReservation(h.db, { userId, orderId })).toEqual({ status: "expired", coins: 60 });
    const first = await recollectLapsedCoins(h.db, { userId, orderId, orderRef: order.id, coins: 60 });
    const again = await recollectLapsedCoins(h.db, { userId, orderId, orderRef: order.id, coins: 60 });
    expect(first).toEqual({ collected: 60, notCollected: 0 });
    expect(again).toEqual({ collected: 60, notCollected: 0 });
    expect(await balance(h.db, userId)).toBe(40);
  });

  it("recollect takes only what the wallet still holds", async () => {
    const { userId, orderId, order } = await fresh();
    await grant(userId, 20);
    expect(await recollectLapsedCoins(h.db, { userId, orderId, orderRef: order.id, coins: 60 })).toEqual({ collected: 20, notCollected: 40 });
  });
});

describe("reversal", () => {
  it("a spend is credited back once however many times it is reversed", async () => {
    const { userId, orderId } = await fresh();
    await grant(userId, 100);
    await commitCoinRedemption(h.db, { userId, coins: 70, currencyValue: 1, orderId });
    const out = await Promise.all([1, 2, 3].map(() => reverseCoinRedemption(h.db, { userId, orderId })));
    expect(out.map((r) => r.coinsReturned).sort((x, y) => y - x)).toEqual([70, 0, 0]);
    expect(await balance(h.db, userId)).toBe(100);
  });

  it("a live hold is released by reversal and the balance returns", async () => {
    const { userId, orderId } = await fresh();
    await grant(userId, 100);
    await reserveCoinRedemption(h.db, { userId, coins: 30, currencyValue: 1, orderId });
    expect(await reverseCoinRedemption(h.db, { userId, orderId })).toEqual({ coinsReturned: 30 });
    expect(await balance(h.db, userId)).toBe(100);
  });

  it("an award is reversed once and only if it exists", async () => {
    const { userId } = await fresh();
    const src = { type: "order", id: `ord_${Math.random()}` };
    expect(await reverseCoinAward(h.db, { userId, eventType: "order_activated", source: src })).toEqual({ coinsReturned: 0 });
    await creditCoins(h.db, { userId, coins: 25, eventType: "order_activated", sourceType: src.type, sourceId: src.id, memo: "earn", cap: null });
    const out = await Promise.all([1, 2].map(() => reverseCoinAward(h.db, { userId, eventType: "order_activated", source: src })));
    expect(out.map((r) => r.coinsReturned).sort((x, y) => y - x)).toEqual([25, 0]);
    expect(await balance(h.db, userId)).toBe(0);
  });
});

describe("credit and award", () => {
  it("a credit guarded by a payment is refused once that payment is no longer paid", async () => {
    const { userId, order } = await fresh();
    const [pay] = await h.db.insert((await import("@/db/d1/schema")).payments).values({ orderId: order.id, method: "cash", status: "refunded", amount: "10.00" } as never).returning();
    const base = { userId, coins: 5, eventType: "order_activated", sourceType: "order", sourceId: order.id, memo: "m", cap: null };
    expect(await creditCoins(h.db, { ...base, requirePaid: pay!.id })).toBe("not_paid");
    expect(await balance(h.db, userId)).toBe(0);
  });

  it("a credit guarded by an order is refused once that order is cancelled", async () => {
    const { userId, order } = await fresh();
    const base = { userId, coins: 5, eventType: "order_activated", sourceType: "order", sourceId: order.id, memo: "m", cap: null, requireLive: order.id };
    await h.d1.exec(`update orders set status = 'cancelled' where id = '${order.id}'`);
    expect(await creditCoins(h.db, base)).toBe("not_paid");
    expect(await balance(h.db, userId)).toBe(0);
    await h.d1.exec(`update orders set status = 'active' where id = '${order.id}'`);
    expect(await creditCoins(h.db, base)).toBe("credited");
  });

  it("a replayed credit books once; the cap skips a credit whole", async () => {
    const { userId } = await fresh();
    const key = `k_${Math.random()}`;
    const c = (coins: number, cap: number | null, sourceId = key) => creditCoins(h.db, { userId, coins, eventType: "order_activated", sourceType: "order", sourceId, memo: "m", cap });
    expect(await c(40, 50)).toBe("credited");
    expect(await c(40, 50)).toBe("already");
    expect(await c(40, 50, `${key}b`)).toBe("cap");
    expect(await balance(h.db, userId)).toBe(40);
  });

  it("awardOrderCoins earns pct of the pre-tax total once, and notes the order when there is no coin value or the cap is hit", async () => {
    const { userId, order } = await fresh();
    const o = { id: order.id, deploymentId: order.deploymentId, userId, total: "200.00", pricingSnapshot: { taxTotal: 0 } };
    const cfg = { pct: 2.5, cap: null, rate: 0.01, currency: "CAD" };
    expect(await awardOrderCoins(h.db, o, "paid", cfg)).toEqual({ coins: 500 });
    expect(await awardOrderCoins(h.db, o, "paid", cfg)).toEqual({ coins: 0, skipped: "already" });
    expect(await awardOrderCoins(h.db, o, "awaiting_payment", cfg)).toEqual({ coins: 0, skipped: "unpaid" });
    const other = await seedOrder(h.db, "pending");
    const o2 = { ...o, id: other.order.id, userId: other.user.id };
    expect(await awardOrderCoins(h.db, o2, "paid", { ...cfg, rate: null })).toEqual({ coins: 0, skipped: "no_rate" });
    expect(await awardOrderCoins(h.db, o2, "paid", { ...cfg, rate: null })).toEqual({ coins: 0, skipped: "no_rate" });
    expect(await n(`select count(*) n from order_activities where order_id = '${o2.id}' and note like 'No coins earned%'`)).toBe(1);
    expect(await balance(h.db, userId)).toBe(500);
  });
});

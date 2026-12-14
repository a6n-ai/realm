import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { redeemCoupon, releaseCouponsForOrder, type RedeemCoupon } from "../coupon-redeem.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
let seq = 0;
async function coupon(over: Partial<typeof schema.coupons.$inferInsert> = {}) {
  const [row] = await h.db.insert(schema.coupons).values({ code: `C${++seq}-${Math.random().toString(36).slice(2, 7)}`, kind: "fixed", name: "Test", ...over } as never).returning();
  return row as unknown as RedeemCoupon & { redemptionCount: number };
}
const count = async (id: string) => n(`select redemption_count n from coupons where id = '${id}'`);

describe("redeemCoupon", () => {
  it("redeems once: count bumped, redemption and discount debit written in cents", async () => {
    const cp = await coupon();
    const { order, user } = await seedOrder(h.db, "pending");
    await redeemCoupon(h.db, { coupon: cp, userId: user.id, orderId: order.id, amountApplied: 12.5 });
    expect(await count(cp.id)).toBe(1);
    expect(await n(`select amount_applied n from coupon_redemptions where coupon_id = '${cp.id}'`)).toBe(1250);
    expect(await n(`select amount n from ledger_entries where order_id = '${order.id}' and type = 'discount'`)).toBe(1250);
  });

  it("the same order redeeming the same coupon again, even concurrently, changes nothing", async () => {
    const cp = await coupon();
    const { order, user } = await seedOrder(h.db, "pending");
    await Promise.all([1, 2, 3].map(() => redeemCoupon(h.db, { coupon: cp, userId: user.id, orderId: order.id, amountApplied: 5 })));
    expect(await count(cp.id)).toBe(1);
    expect(await n(`select count(*) n from ledger_entries where order_id = '${order.id}' and type = 'discount'`)).toBe(1);
  });

  it("a deferred settlement records the redemption even when the coupon filled in between: the customer already paid the discounted price", async () => {
    const cp = await coupon({ maxRedemptions: 1, maxPerUser: 1 });
    const a = await seedOrder(h.db, "pending");
    const b = await seedOrder(h.db, "pending");
    await redeemCoupon(h.db, { coupon: cp, userId: a.user.id, orderId: a.order.id, amountApplied: 3 });
    await expect(redeemCoupon(h.db, { coupon: cp, userId: b.user.id, orderId: b.order.id, amountApplied: 3 })).rejects.toThrow("Coupon redemption limit reached");
    await redeemCoupon(h.db, { coupon: cp, userId: b.user.id, orderId: b.order.id, amountApplied: 3, deferredSettlement: true });
    expect(await count(cp.id)).toBe(2);
    expect(await n(`select count(*) n from ledger_entries where order_id = '${b.order.id}' and type = 'discount'`)).toBe(1);
    // The per-user cap still holds: a second paid order of the same customer on a single-use coupon is refused.
    const solo = await coupon({ maxPerUser: 1 });
    const first = await seedOrder(h.db, "pending");
    const again = await seedOrder(h.db, "pending");
    await redeemCoupon(h.db, { coupon: solo, userId: first.user.id, orderId: first.order.id, amountApplied: 3, deferredSettlement: true });
    await expect(redeemCoupon(h.db, { coupon: solo, userId: first.user.id, orderId: again.order.id, amountApplied: 3, deferredSettlement: true })).rejects.toThrow("Per-user redemption limit reached");
  });

  it("global cap: five concurrent orders on a coupon with 2 uses left give exactly 2 redemptions", async () => {
    const cp = await coupon({ maxRedemptions: 2 });
    const os = await Promise.all(Array.from({ length: 5 }, () => seedOrder(h.db, "pending")));
    const out = await Promise.allSettled(os.map((o) => redeemCoupon(h.db, { coupon: cp, userId: o.user.id, orderId: o.order.id, amountApplied: 1 })));
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect((out.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toBe("Coupon redemption limit reached");
    expect(await count(cp.id)).toBe(2);
    expect(await n(`select count(*) n from coupon_redemptions where coupon_id = '${cp.id}'`)).toBe(2);
  });

  it("per-user cap holds under concurrency and leaves no half-written rows", async () => {
    const cp = await coupon({ maxPerUser: 1 });
    const first = await seedOrder(h.db, "pending");
    const second = await seedOrder(h.db, "pending");
    const out = await Promise.allSettled([first, second].map((o) => redeemCoupon(h.db, { coupon: cp, userId: first.user.id, orderId: o.order.id, amountApplied: 1 })));
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((out.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toBe("Per-user redemption limit reached");
    expect(await count(cp.id)).toBe(1);
    expect(await n(`select count(*) n from ledger_entries where type = 'discount' and memo = 'Coupon ${cp.code}'`)).toBe(1);
  });

  it("a rep's daily budget is shared with the codes they issued", async () => {
    const owner = await seedOrder(h.db, "pending");
    const daily = await coupon({ kind: "rep_daily", ownerUserId: owner.user.id, istDate: "2026-12-14", maxRedemptions: 2, redemptionCount: 1 });
    await coupon({ kind: "rep_code", ownerUserId: owner.user.id, istDate: "2026-12-14" });
    const a = await seedOrder(h.db, "pending");
    await expect(redeemCoupon(h.db, { coupon: daily, userId: a.user.id, orderId: a.order.id, amountApplied: 1 })).rejects.toThrow("discount limit");
    expect(await count(daily.id)).toBe(1);
  });
});

describe("group-only coupons", () => {
  it("an outsider and a removed member are refused with nothing written; a member and a deferred settlement pass", async () => {
    const insider = await seedOrder(h.db, "pending");
    const outsider = await seedOrder(h.db, "pending");
    const [g] = await h.db.insert(schema.customerGroups).values({ name: `g${Math.random()}`, filters: [] } as never).returning();
    await h.db.insert(schema.customerGroupMembers).values({ groupId: g!.id, userId: insider.user.id } as never);
    const cp = await coupon({ customerGroupId: g!.id });
    await expect(redeemCoupon(h.db, { coupon: cp, userId: outsider.user.id, orderId: outsider.order.id, amountApplied: 1 })).rejects.toThrow("isn't available for your account");
    expect(await count(cp.id)).toBe(0);
    expect(await n(`select count(*) n from ledger_entries where order_id = '${outsider.order.id}'`)).toBe(0);
    await redeemCoupon(h.db, { coupon: cp, userId: insider.user.id, orderId: insider.order.id, amountApplied: 1 });
    await h.d1.exec(`delete from coin_grant_group_members where user_id = '${insider.user.id}'`);
    const second = await seedOrder(h.db, "pending");
    await expect(redeemCoupon(h.db, { coupon: cp, userId: insider.user.id, orderId: second.order.id, amountApplied: 1 })).rejects.toThrow("isn't available");
    await redeemCoupon(h.db, { coupon: cp, userId: insider.user.id, orderId: second.order.id, amountApplied: 1, deferredSettlement: true });
    expect(await count(cp.id)).toBe(2);
  });
});

describe("releaseCouponsForOrder", () => {
  it("frees the count and the per-user slot once, keeps the ledger debit", async () => {
    const cp = await coupon({ maxPerUser: 1 });
    const { order, user } = await seedOrder(h.db, "pending");
    await redeemCoupon(h.db, { coupon: cp, userId: user.id, orderId: order.id, amountApplied: 3 });
    await Promise.all([releaseCouponsForOrder(h.db, order.id), releaseCouponsForOrder(h.db, order.id)]);
    expect(await count(cp.id)).toBe(0);
    expect(await n(`select count(*) n from coupon_redemptions where order_id = '${order.id}'`)).toBe(0);
    expect(await n(`select count(*) n from ledger_entries where order_id = '${order.id}' and type = 'discount'`)).toBe(1);
    const again = await seedOrder(h.db, "pending");
    await redeemCoupon(h.db, { coupon: cp, userId: user.id, orderId: again.order.id, amountApplied: 3 });
    expect(await count(cp.id)).toBe(1);
  });
});

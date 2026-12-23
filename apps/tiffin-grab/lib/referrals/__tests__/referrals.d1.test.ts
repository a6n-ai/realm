import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { balance } from "@/lib/wallet/wallet.d1";
import { awardReferral, reverseReferral, type ReferralConfig } from "../referrals.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const cfg: ReferralConfig = { mode: "flat", referrerValue: 60, friendValue: 60, maxPerReferrer: null, rate: null, walletCap: null };

async function pair() {
  const friend = await seedOrder(h.db, "active");
  const referrer = await seedOrder(h.db, "active");
  const [ref] = await h.db.insert(schema.referrals).values({ referrerUserId: referrer.user.id, referredUserId: friend.user.id } as never).returning();
  await h.d1.exec(`update users set status = 'active' where id in ('${friend.user.id}','${referrer.user.id}')`);
  const order = { id: friend.order.id, deploymentId: friend.order.deploymentId, userId: friend.user.id, total: "100.00", pricingSnapshot: { taxTotal: 0 } };
  return { friend, referrer, ref: ref!, order };
}

describe("awardReferral", () => {
  it("pays both once under concurrent verify and activate", async () => {
    const { friend, referrer, ref, order } = await pair();
    const out = await Promise.all([1, 2, 3].map(() => awardReferral(h.db, order, "paid", cfg)));
    expect(out.every((r) => r.friend === 60 && r.referrer === 60)).toBe(true);
    expect(await balance(h.db, friend.user.id)).toBe(60);
    expect(await balance(h.db, referrer.user.id)).toBe(60);
    expect(await n(`select count(*) n from referrals where id = '${ref.id}' and status = 'rewarded' and friend_coins = 60 and referrer_coins = 60`)).toBe(1);
    expect(await n(`select count(*) n from order_activities where order_id = '${order.id}' and note like 'Referral:%'`)).toBe(1);
  });

  it("an unpaid order or a second order of the same friend pays nothing", async () => {
    const { order, friend } = await pair();
    expect(await awardReferral(h.db, order, "awaiting_payment", cfg)).toEqual({ friend: 0, referrer: 0 });
    await awardReferral(h.db, order, "paid", cfg);
    const later = await seedOrder(h.db, "active");
    expect(await awardReferral(h.db, { ...order, id: later.order.id, deploymentId: later.order.deploymentId }, "paid", cfg)).toEqual({ friend: 0, referrer: 0 });
    expect(await balance(h.db, friend.user.id)).toBe(60);
  });

  it("a crash after the friend's credit is finished by the replay without paying the friend twice", async () => {
    const { friend, referrer, order } = await pair();
    const broken = await awardReferral(h.db, order, "paid", { ...cfg, referrerValue: 0 });
    expect(broken.friend).toBe(60);
    await h.d1.exec(`update referrals set status = 'joined', skip_reason = null, friend_coins = 0 where referred_user_id = '${friend.user.id}'`);
    const again = await awardReferral(h.db, order, "paid", cfg);
    expect(again).toEqual({ friend: 60, referrer: 60 });
    expect(await balance(h.db, friend.user.id)).toBe(60);
    expect(await balance(h.db, referrer.user.id)).toBe(60);
  });

  it("the referrer cap holds across two friends rewarded at once", async () => {
    const referrer = await seedOrder(h.db, "active");
    await h.d1.exec(`update users set status = 'active' where id = '${referrer.user.id}'`);
    const friends = await Promise.all([seedOrder(h.db, "active"), seedOrder(h.db, "active")]);
    for (const f of friends) await h.db.insert(schema.referrals).values({ referrerUserId: referrer.user.id, referredUserId: f.user.id } as never);
    const out = await Promise.all(friends.map((f) => awardReferral(h.db, { id: f.order.id, deploymentId: f.order.deploymentId, userId: f.user.id, total: "100.00", pricingSnapshot: {} }, "paid", { ...cfg, maxPerReferrer: 1 })));
    expect(out.filter((r) => r.referrer > 0)).toHaveLength(1);
    expect(await balance(h.db, referrer.user.id)).toBe(60);
  });

  it("the referrer cap holds across four friends rewarded at once, counted from what was paid", async () => {
    const referrer = await seedOrder(h.db, "active");
    await h.d1.exec(`update users set status = 'active' where id = '${referrer.user.id}'`);
    const friends = await Promise.all([1, 2, 3, 4].map(() => seedOrder(h.db, "active")));
    for (const f of friends) await h.db.insert(schema.referrals).values({ referrerUserId: referrer.user.id, referredUserId: f.user.id } as never);
    const out = await Promise.all(friends.map((f) => awardReferral(h.db, { id: f.order.id, deploymentId: f.order.deploymentId, userId: f.user.id, total: "100.00", pricingSnapshot: {} }, "paid", { ...cfg, maxPerReferrer: 2 })));
    expect(out.filter((r) => r.referrer > 0)).toHaveLength(2);
    expect(await balance(h.db, referrer.user.id)).toBe(120);
  });

  it("no reward lands once the payment is no longer paid", async () => {
    const { friend, order } = await pair();
    const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, method: "cash", status: "refunded", amount: "100.00" } as never).returning();
    expect(await awardReferral(h.db, order, "paid", cfg, pay!.id)).toEqual({ friend: 0, referrer: 0, skipped: "not_paid" });
    expect(await balance(h.db, friend.user.id)).toBe(0);
  });

  it("no reward lands on a cancelled order, and the claim is left free for a later paid first order", async () => {
    const { friend, referrer, ref, order } = await pair();
    await h.d1.exec(`update orders set status = 'cancelled' where id = '${order.id}'`);
    expect(await awardReferral(h.db, order, "paid", cfg)).toEqual({ friend: 0, referrer: 0 });
    expect(await balance(h.db, friend.user.id)).toBe(0);
    expect(await balance(h.db, referrer.user.id)).toBe(0);
    expect((await h.d1.prepare(`select qualifying_order_id q from referrals where id = '${ref.id}'`).first<{ q: string | null }>())!.q).toBeNull();
  });

  it("a payment refunded mid-award frees the claim", async () => {
    const { ref, order } = await pair();
    const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, method: "cash", status: "refunded", amount: "100.00" } as never).returning();
    expect(await awardReferral(h.db, order, "paid", cfg, pay!.id)).toMatchObject({ skipped: "not_paid" });
    expect((await h.d1.prepare(`select qualifying_order_id q from referrals where id = '${ref.id}'`).first<{ q: string | null }>())!.q).toBeNull();
  });

  it("an inactive referrer gets nothing and the friend still does", async () => {
    const { referrer, order } = await pair();
    await h.d1.exec(`update users set status = 'suspended' where id = '${referrer.user.id}'`);
    const r = await awardReferral(h.db, order, "paid", cfg);
    expect(r).toEqual({ friend: 60, referrer: 0, skipped: "referrer_inactive" });
  });

  it("pct mode without a coin value pays nothing and says why", async () => {
    const { order } = await pair();
    expect(await awardReferral(h.db, order, "paid", { ...cfg, mode: "pct", rate: null })).toEqual({ friend: 0, referrer: 0, skipped: "no_rate" });
  });
});

describe("reverseReferral", () => {
  it("takes both rewards back once and marks the referral reversed", async () => {
    const { friend, referrer, ref, order } = await pair();
    await awardReferral(h.db, order, "paid", cfg);
    await Promise.all([reverseReferral(h.db, order), reverseReferral(h.db, order)]);
    expect(await balance(h.db, friend.user.id)).toBe(0);
    expect(await balance(h.db, referrer.user.id)).toBe(0);
    expect(await n(`select count(*) n from referrals where id = '${ref.id}' and status = 'reversed'`)).toBe(1);
  });
});

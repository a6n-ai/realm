import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NotFoundError } from "@foundry/commons";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { balance } from "@/lib/wallet/wallet.d1";
import type { ReferralConfig } from "../referrals.d1";
import { WP_PREFIX } from "@/lib/orders/wordpress-import";
import * as svc from "../referrals.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const cfg: ReferralConfig = { mode: "flat", referrerValue: 60, friendValue: 40, maxPerReferrer: null, rate: null, walletCap: null };
const fx = { config: async () => cfg };
let k = 0;

async function referrer() {
  const r = await seedOrder(h.db, "active");
  const code = `RF${String(100 + k++)}X`;
  await h.d1.exec(`update users set status = 'active', role = 'user', name = 'Rita Referrer', referral_code = '${code}', email_verified = 1 where id = '${r.user.id}'`);
  return { ...r, code };
}
async function friend(paid = false) {
  const f = await seedOrder(h.db, "active");
  await h.d1.exec(`update users set status = 'active', role = 'user', email_verified = 1 where id = '${f.user.id}'`);
  if (paid) await h.db.insert(schema.payments).values({ orderId: f.order.id, method: "cash", status: "paid", amount: "200.00" } as never);
  return f;
}

describe("attachReferral", () => {
  it("links a verified new customer once, even when three sign-ins race", async () => {
    const r = await referrer();
    const f = await friend();
    const out = await Promise.all([1, 2, 3].map(() => svc.attachReferral(h.db, f.user.id, r.code.toLowerCase())));
    expect(out.filter((x) => x === "attached")).toHaveLength(1);
    expect(out.filter((x) => x === "already")).toHaveLength(2);
    expect(await n(`select count(*) n from referrals where referred_user_id = '${f.user.id}' and referrer_user_id = '${r.user.id}' and status = 'joined'`)).toBe(1);
    expect(await n(`select count(*) n from users where id = '${f.user.id}' and referred_by_user_id = '${r.user.id}'`)).toBe(1);
    expect(await svc.pendingFriendGift(h.db, f.user.id)).toEqual({ from: "Rita" });
  });

  it("refuses an unknown code, yourself, an unverified account, a customer who already paid, and a 2-cycle", async () => {
    const r = await referrer();
    const f = await friend();
    expect(await svc.attachReferral(h.db, f.user.id, "ZZZZZZ")).toBe("unknown_code");
    expect(await svc.attachReferral(h.db, r.user.id, r.code)).toBe("self");
    const unverified = await friend();
    await h.d1.exec(`update users set email_verified = 0 where id = '${unverified.user.id}'`);
    expect(await svc.attachReferral(h.db, unverified.user.id, r.code)).toBe("not_eligible");
    const paid = await friend(true);
    expect(await svc.attachReferral(h.db, paid.user.id, r.code)).toBe("not_eligible");
    expect(await svc.attachReferral(h.db, "nobody", r.code)).toBe("not_eligible");
    await h.d1.exec(`update users set referred_by_user_id = '${f.user.id}' where id = '${r.user.id}'`);
    expect(await svc.attachReferral(h.db, f.user.id, r.code)).toBe("not_eligible");
    expect(await n(`select count(*) n from referrals where referred_user_id = '${f.user.id}'`)).toBe(0);
  });

  it("a payment landing between the read and the write cannot slip a referral onto a paying customer", async () => {
    const r = await referrer();
    const f = await friend();
    const [first, second] = await Promise.all([
      svc.attachReferral(h.db, f.user.id, r.code),
      h.db.insert(schema.payments).values({ orderId: f.order.id, method: "cash", status: "paid", amount: "200.00" } as never),
    ]);
    const linked = await n(`select count(*) n from referrals where referred_user_id = '${f.user.id}'`);
    expect(first === "attached" ? linked === 1 : linked === 0).toBe(true);
    expect(second).toBeDefined();
  });
});

describe("staffAttachReferral", () => {
  it("a percentage payout is worked out on dollars, not on the stored cents", async () => {
    const r = await referrer();
    const f = await friend(true);
    const pct = { ...cfg, mode: "pct" as const, referrerValue: 5, friendValue: 0, rate: 0.01 };
    const out = await svc.staffAttachReferral(h.db, { id: null, visible: "all" }, f.user.id, r.code, { config: async () => pct });
    // $200.00 order, 5% of it back, one coin per cent: 1000 coins. Read as cents it would be 100000.
    expect(out).toMatchObject({ result: "attached", referrer: 1000 });
  });

  it("a payment refunded between the read and the payout pays no coins", async () => {
    const r = await referrer();
    const f = await friend(true);
    const refunding = { config: async () => { await h.d1.exec(`update payments set status = 'refunded' where order_id = '${f.order.id}'`); return cfg; } };
    const out = await svc.staffAttachReferral(h.db, { id: null, visible: "all" }, f.user.id, r.code, refunding);
    expect(await n(`select count(*) n from wallet_ledger where source_type = 'referral' and user_id in ('${r.user.id}', '${f.user.id}')`)).toBe(0);
    expect(out).not.toMatchObject({ referrer: 60 });
  });

  it("pays both on a first paid order, notes it on the order, and a replay changes nothing", async () => {
    const r = await referrer();
    const f = await friend(true);
    const staff = { id: null, visible: [f.org.id] };
    const out = await svc.staffAttachReferral(h.db, staff, f.user.id, r.code, fx);
    expect(out).toEqual({ result: "attached", friend: 40, referrer: 60 });
    expect(await balance(h.db, f.user.id)).toBe(40);
    expect(await balance(h.db, r.user.id)).toBe(60);
    expect(await n(`select count(*) n from order_activities where order_id = '${f.order.id}' and note like 'Referral code %added by staff'`)).toBe(1);
    expect(await svc.staffAttachReferral(h.db, staff, f.user.id, r.code, fx)).toEqual({ result: "already" });
    expect(await balance(h.db, r.user.id)).toBe(60);
  });

  it("links without paying when there is no paid order yet; a second paid order is a repeat customer", async () => {
    const r = await referrer();
    const f = await friend();
    expect(await svc.staffAttachReferral(h.db, { id: null, visible: "all" }, f.user.id, r.code, fx)).toEqual({ result: "attached", friend: 0, referrer: 0 });
    const g = await friend(true);
    const [second] = await h.db.insert(schema.orders).values({ ...g.order, id: undefined, deploymentId: `${g.order.deploymentId}-2`, createdAt: g.order.createdAt + 5 } as never).returning();
    await h.db.insert(schema.payments).values({ orderId: second!.id, method: "cash", status: "paid", amount: "200.00" } as never);
    expect(await svc.staffAttachReferral(h.db, { id: null, visible: "all" }, g.user.id, r.code, fx)).toEqual({ result: "repeat_customer" });
    const wp = await friend();
    await h.d1.exec(`update orders set deployment_id = '${WP_PREFIX}${k++}' where id = '${wp.order.id}'`);
    expect(await svc.staffAttachReferral(h.db, { id: null, visible: "all" }, wp.user.id, r.code, fx)).toEqual({ result: "repeat_customer" });
  });

  it("an interrupted payout is finished by pressing it again, never paid twice", async () => {
    const r = await referrer();
    const f = await friend(true);
    const staff = { id: null, visible: "all" as const };
    await svc.staffAttachReferral(h.db, staff, f.user.id, r.code, { config: async () => { throw new Error("settings down"); } }).catch(() => undefined);
    expect(await n(`select count(*) n from referrals where referred_user_id = '${f.user.id}' and status = 'joined'`)).toBe(1);
    expect(await svc.staffAttachReferral(h.db, staff, f.user.id, r.code, fx)).toEqual({ result: "attached", friend: 40, referrer: 60 });
    expect(await svc.staffAttachReferral(h.db, staff, f.user.id, r.code, fx)).toEqual({ result: "already" });
    expect(await balance(h.db, f.user.id)).toBe(40);
  });

  it("staff of another organization, or with none, cannot see or attach the customer", async () => {
    const r = await referrer();
    const f = await friend(true);
    for (const visible of [[(await seedOrder(h.db)).org.id], []]) {
      await expect(svc.staffAttachReferral(h.db, { id: null, visible }, f.user.id, r.code, fx)).rejects.toThrow(NotFoundError);
      await expect(svc.getReferralInfo(h.db, visible, f.user.id)).rejects.toThrow(NotFoundError);
    }
    expect(await n(`select count(*) n from referrals where referred_user_id = '${f.user.id}'`)).toBe(0);
  });
});

describe("readers", () => {
  it("a customer with no order or membership opens for any staff, one tied to another organization does not", async () => {
    const [bare] = await h.db.insert(schema.users).values({ email: `bare${k++}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    const tied = await seedOrder(h.db);
    for (const visible of [[(await seedOrder(h.db)).org.id], []]) {
      expect((await svc.getReferralInfo(h.db, visible, bare!.id)).friends).toEqual([]);
      await expect(svc.getReferralInfo(h.db, visible, tied.user.id)).rejects.toThrow(NotFoundError);
    }
  });

  it("codes are made once and unique; the referrer lookup needs an active customer", async () => {
    const f = await friend();
    const code = await svc.getOrCreateReferralCode(h.db, f.user.id);
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(await svc.getOrCreateReferralCode(h.db, f.user.id)).toBe(code);
    expect((await svc.findReferrerByCode(h.db, ` ${code.toLowerCase()} `))?.id).toBe(f.user.id);
    await h.d1.exec(`update users set status = 'suspended' where id = '${f.user.id}'`);
    expect(await svc.findReferrerByCode(h.db, code)).toBeNull();
  });

  it("summary, list, info and stats follow the visible customers", async () => {
    const r = await referrer();
    const f = await friend(true);
    await svc.staffAttachReferral(h.db, { id: null, visible: "all" }, f.user.id, r.code, fx);
    const settings = { mode: "flat", referrerValue: 60, friendValue: 40 } as never;
    const sum = await svc.getReferralSummary(h.db, r.user.id, settings);
    expect(sum).toMatchObject({ code: r.code, totalCoins: 60, canEnterCode: true });
    expect((await svc.getReferralSummary(h.db, f.user.id, settings)).canEnterCode).toBe(false);
    expect(sum.friends).toHaveLength(1);
    expect(sum.friends[0]!.status).toBe("rewarded");

    const mine = await svc.listReferrals(h.db, [f.org.id], { page: 0, pageSize: 20 });
    expect(mine.rows.map((x) => x.friend.publicId)).toEqual([f.user.id]);
    expect(mine.rows[0]).toMatchObject({ referrerCoins: 60, friendCoins: 40, status: "rewarded", orderPublicId: f.order.id });
    expect((await svc.listReferrals(h.db, [f.org.id], { page: 0, pageSize: 20, status: "joined" })).total).toBe(0);
    expect((await svc.listReferrals(h.db, "all", { page: 0, pageSize: 5, search: f.user.email! })).total).toBe(1);
    expect(await svc.listReferrals(h.db, [], { page: 0, pageSize: 20 })).toEqual({ rows: [], total: 0 });

    // The referrer belongs to another client: the friend's staff see the friend, not who referred them, and never the referrer's email.
    const info = await svc.getReferralInfo(h.db, [f.org.id], f.user.id);
    expect(info.referredBy).toBeNull();
    expect(mine.rows[0]!.referrer).toEqual({ publicId: null, name: null, email: "" });
    expect((await svc.listReferrals(h.db, [f.org.id], { page: 0, pageSize: 5, search: r.user.email! })).total).toBe(0);
    expect((await svc.getReferralInfo(h.db, "all", f.user.id)).referredBy?.publicId).toBe(r.user.id);
    expect((await svc.listReferrals(h.db, "all", { page: 0, pageSize: 5 })).rows.find((x) => x.friend.publicId === f.user.id)!.referrer.email).toBe(r.user.email);
    expect((await svc.getReferralInfo(h.db, [f.org.id], r.user.id).catch(() => "hidden"))).toBe("hidden");
    expect(await svc.referralStats(h.db, [f.org.id])).toEqual({ total: 1, rewarded: 1, waiting: 0, referrerCoins: 60, friendCoins: 40 });
    expect(await svc.referralStats(h.db, [])).toEqual({ total: 0, rewarded: 0, waiting: 0, referrerCoins: 0, friendCoins: 0 });
  });
});

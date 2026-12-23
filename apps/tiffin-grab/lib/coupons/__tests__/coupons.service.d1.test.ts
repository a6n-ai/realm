import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { zonedDateIso } from "@foundry/commons";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import type { DiscountPolicy } from "@/db/schema/types";
import { redeemCoupon } from "../coupon-redeem.d1";
import { deleteCoupon, findCouponByCode, getTodayRepCoupon, issueRepCode, listAvailableCoupons, mintRepDaily } from "../coupons.service.d1";
import { mintRepCoupons } from "../mint-rep-coupons.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}${(n()).toString(36)}`;
const n = () => (seq += 1);
const policy = (over: Partial<DiscountPolicy["repDaily"]> = {}): DiscountPolicy => ({ enabledKinds: [], repDaily: { enabled: true, defaultCapPct: 20, defaultCapAmount: 50, defaultDailyUses: 3, codeValidityHours: 48, perRep: {}, ...over } });
const deps = (p = policy()) => ({ discountPolicy: async () => p });
const staff = async (role = "admin") => {
  const [u] = await h.db.insert(s.users).values({ email: `r${tag()}@example.com`, role, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
  return u!;
};
const day = () => `2099-01-${String(10 + (n() % 80)).padStart(2, "0")}`;
const issue = (owner: string, istDate: string, over = {}) => issueRepCode(h.db, { ownerUserId: owner, istDate, amount: 10, capPct: 20, capAmount: 50, dailyUses: 2, expiresAt: Date.now() + 86_400_000, ...over });

describe("issueRepCode", () => {
  it("stores a single-use staff code and stops at the daily budget", async () => {
    const rep = await staff(); const d = day();
    const a = await issue(rep.id, d, { note: " for Sam " });
    expect(a).toMatchObject({ usedToday: 1 });
    expect(a.code).toMatch(/^TG-[A-Z2-9]{6}$/);
    const row = await findCouponByCode(h.db, a.code.toLowerCase());
    expect(row).toMatchObject({ kind: "rep_code", valueAmount: "10.00", capPct: "20.00", maxRedemptions: 1, stackable: true, visible: false, ownerUserId: rep.id, istDate: d, description: "for Sam", redemptionCount: 0 });
    expect(await issue(rep.id, d)).toMatchObject({ usedToday: 2 });
    await expect(issue(rep.id, d)).rejects.toThrow("You have reached today's discount limit");
    expect(await issue(rep.id, day())).toMatchObject({ usedToday: 1 });
  });

  it("two parallel issues can not both take the last use", async () => {
    const rep = await staff(); const d = day();
    const r = await Promise.allSettled([issue(rep.id, d, { dailyUses: 1 }), issue(rep.id, d, { dailyUses: 1 }), issue(rep.id, d, { dailyUses: 1 })]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(r.filter((x) => x.status === "rejected")).toHaveLength(2);
  });

  it("refuses a zero amount and one above the ceiling", async () => {
    const rep = await staff();
    await expect(issue(rep.id, day(), { amount: 0 })).rejects.toThrow("Enter a discount amount");
    await expect(issue(rep.id, day(), { amount: 60 })).rejects.toThrow("up to $50.00");
    await expect(issue(rep.id, day(), { capPct: 0 })).rejects.toThrow("up to $50.00");
  });

  it("an issued code counts toward the budget shared with the daily coupon", async () => {
    const rep = await staff(); const d = day();
    await mintRepDaily(h.db, { ownerUserId: rep.id, ownerPublicId: rep.id, istDate: d, capPct: 20, capAmount: 50, dailyUses: 2, expiresAt: Date.now() + 1e6 });
    await issue(rep.id, d, { dailyUses: 2 });
    await expect(issue(rep.id, d, { dailyUses: 1 })).rejects.toThrow("limit");
    // The rep_daily coupon contributes its redemption_count (0) and the issued code 1.
    expect(await getTodayRepCoupon(h.db, deps(), rep.id, d)).toMatchObject({ used: 1, total: 2, capPct: 20, capAmount: 50 });
  });
});

describe("mintRepDaily / mintRepCoupons", () => {
  it("is idempotent per rep and day, with the code suffix from the id", async () => {
    const rep = await staff(); const d = day();
    const input = { ownerUserId: rep.id, ownerPublicId: rep.id, istDate: d, capPct: 12.5, capAmount: 40, dailyUses: 0, expiresAt: Date.now() + 1e6 };
    expect(await mintRepDaily(h.db, input)).toBe(true);
    expect(await mintRepDaily(h.db, input)).toBe(false);
    const [c] = await h.db.select().from(s.coupons).where(eq(s.coupons.ownerUserId, rep.id));
    expect(c).toMatchObject({ code: `REP-${d}-${rep.id.split("_").at(-1)}`, kind: "rep_daily", capPct: "12.50", capAmount: "40.00", maxRedemptions: 1, maxPerUser: 1, active: true });
  });

  it("mints for active staff with an allowance only, skips the rest, and a re-run changes nothing", async () => {
    const on = await staff("admin"); const off = await staff("member");
    await staff("user");
    const p = policy({ perRep: { [off.id]: { active: false } } as never });
    const now = Date.UTC(2099, 5, 15, 15);
    const d = { timezone: async () => "America/Toronto", discountPolicy: async () => p };
    const first = await mintRepCoupons(h.db, d, now);
    expect(first.istDate).toBe(zonedDateIso(now, "America/Toronto"));
    expect(first.minted).toBeGreaterThanOrEqual(1);
    const mine = await h.db.select().from(s.coupons).where(eq(s.coupons.ownerUserId, on.id));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.expiresAt).toBe(Date.UTC(2099, 5, 16, 4)); // midnight Toronto (EDT, UTC-4)
    expect(await h.db.select().from(s.coupons).where(eq(s.coupons.ownerUserId, off.id))).toHaveLength(0);
    const again = await mintRepCoupons(h.db, d, now);
    expect(again.minted).toBe(0);
    expect(again.skipped).toBe(first.minted + first.skipped);
    expect(await mintRepCoupons(h.db, { ...d, discountPolicy: async () => policy({ enabled: false }) }, now)).toMatchObject({ minted: 0, skipped: 0 });
  });
});

describe("browse list, lookup and switch-off", () => {
  it("lists visible, live, usable coupons only and never staff ones", async () => {
    const k = tag().toUpperCase();
    const mk = async (over: Record<string, unknown>) => (await h.db.insert(s.coupons).values({ code: `L${k}${n()}`, kind: "fixed", name: "T", valueAmount: "5.00", ...over } as never).returning())[0]!;
    const ok = await mk({});
    const hidden = await mk({ visible: false });
    const off = await mk({ active: false });
    const expired = await mk({ expiresAt: Date.now() - 1000 });
    const full = await mk({ maxRedemptions: 1, redemptionCount: 1 });
    const first = await mk({ kind: "first_order", valuePct: "10.00", valueAmount: null });
    const staffCode = await mk({ kind: "rep_code" });
    const codes = (await listAvailableCoupons(h.db, deps())).map((c) => c.code);
    expect(codes).toContain(ok.code);
    for (const c of [hidden, off, expired, full, staffCode]) expect(codes).not.toContain(c.code);
    expect(codes).toContain(first.code);

    const { order, user } = await seedOrder(h.db, "active");
    expect((await listAvailableCoupons(h.db, deps(), user.id)).map((c) => c.code)).toContain(ok.code);

    const used = await mk({ maxPerUser: 1 });
    await redeemCoupon(h.db, { coupon: used, userId: user.id, orderId: order.id, amountApplied: 5 });
    expect((await listAvailableCoupons(h.db, deps(), user.id)).map((c) => c.code)).not.toContain(used.code);
    expect((await listAvailableCoupons(h.db, deps())).map((c) => c.code)).toContain(used.code);
  });

  it("deleteCoupon switches it off, audits, and refuses an unknown id", async () => {
    const [c] = await h.db.insert(s.coupons).values({ code: `D${tag()}`.toUpperCase(), kind: "fixed", name: "T", valueAmount: "5.00" } as never).returning();
    const seen: unknown[] = [];
    expect(await deleteCoupon(h.db, c!.id, { audit: async (e) => { seen.push(e); } })).toBe(1);
    expect((await h.db.select().from(s.coupons).where(eq(s.coupons.id, c!.id)))[0]!.active).toBe(false);
    expect(seen).toEqual([{ entity: "coupons", entityPublicId: c!.id, operation: "update", changes: { active: false } }]);
    await expect(findCouponByCode(h.db, c!.code)).rejects.toThrow("Invalid coupon code");
    await expect(deleteCoupon(h.db, "cpn_nope")).rejects.toThrow("Coupon not found");
  });
});

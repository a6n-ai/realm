import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import type { DiscountPolicy } from "@/db/schema/types";
import { hasPaidOrder } from "@/lib/orders/paid-history.d1";
import { createCouponPricing } from "../coupon-pricing.d1";
import { applyDiscountLaneWith } from "../discount-lane-core";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const code = () => `P${++seq}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const policy = (perRep: DiscountPolicy["repDaily"]["perRep"] = {}): DiscountPolicy => ({ enabledKinds: [], repDaily: { enabled: true, defaultCapPct: 50, defaultCapAmount: 50, defaultDailyUses: 3, codeValidityHours: 48, perRep } });
const pricing = (p = policy()) => createCouponPricing(h.db, { discountPolicy: async () => p });
async function coupon(over: Record<string, unknown> = {}) {
  const [row] = await h.db.insert(s.coupons).values({ code: code(), kind: "fixed", name: "T", valueAmount: "10.00", ...over } as never).returning();
  return row!;
}
/** Unique auto-apply coupons would stack into every other test, so each autoApply test uses its own food category. */
const cat = () => `cat${++seq}`;

describe("coupon pricing on D1", () => {
  it("an auto-apply coupon takes its share; a typed code that is unknown or expired is reported, not thrown", async () => {
    const c = cat();
    await coupon({ kind: "percentage", valuePct: "10.00", valueAmount: null, autoApply: true, planTypes: [c] });
    const gone = await coupon({ expiresAt: Date.now() - 1000 });
    const r = await pricing().resolveBestCoupons({ subtotal: 200, foodCategory: c, userId: null, paymentMethodId: null, manualCodes: ["nope", gone.code.toLowerCase()] });
    expect(r.lines.map((l) => l.amount)).toEqual([20]);
    expect(r.manualErrors.map((e) => e.error)).toEqual(["Invalid coupon code", "This coupon has expired"]);
    expect(r.manualErrors[0]!.errorCode).toBe("invalid_code");
  });

  it("the best set wins: stackables combine, an exclusive that saves more beats them, the loser is named", async () => {
    const c = cat();
    await coupon({ valueAmount: "10.00", stackable: true, autoApply: true, planTypes: [c] });
    await coupon({ valueAmount: "5.00", stackable: true, autoApply: true, planTypes: [c] });
    const big = await coupon({ valueAmount: "40.00", planTypes: [c] });
    const small = await coupon({ valueAmount: "3.00", planTypes: [c] });
    const r = await pricing().resolveBestCoupons({ subtotal: 100, foodCategory: c, userId: null, paymentMethodId: null, manualCodes: [big.code, small.code] });
    expect(r.redemptions.map((x) => x.amount)).toEqual([40]);
    expect(r.notApplied).toEqual([{ code: small.code, reason: `Can't be combined with ${big.code}, which saves more` }]);
    const none = await pricing().resolveBestCoupons({ subtotal: 100, foodCategory: c, userId: null, paymentMethodId: null });
    expect(none.redemptions.map((x) => x.amount)).toEqual([10, 5]);
  });

  it("minimum, plan, payment method and fully-redeemed rules each refuse with their own message", async () => {
    const p = pricing();
    const ctx = { foodCategory: "veg", userId: null, paymentMethodId: "stripe" };
    const min = await coupon({ minSubtotal: "100.00" });
    await expect(p.validatePublicCode(min.code, { ...ctx, subtotal: 60 })).rejects.toThrow("Add $40.00 more");
    const plan = await coupon({ planTypes: ["jain"] });
    await expect(p.validatePublicCode(plan.code, { ...ctx, subtotal: 60 })).rejects.toThrow("not valid for the selected plan");
    const pm = await coupon({ allowedPaymentMethods: ["etransfer"] });
    await expect(p.validatePublicCode(pm.code, { ...ctx, subtotal: 60 })).rejects.toMatchObject({ message: expect.stringContaining("payment method"), errorCode: "payment_method" });
    const used = await coupon({ maxRedemptions: 1, redemptionCount: 1 });
    await expect(p.validatePublicCode(used.code, { ...ctx, subtotal: 60 })).rejects.toThrow("fully redeemed");
    expect((await p.validatePublicCode((await coupon({ valueAmount: "7.00" })).code, { ...ctx, subtotal: 60 })).amount).toBe(7);
  });

  it("a group-only coupon is for its members; maxPerUser counts used and payment-pending holds; first-order dies after a paid order", async () => {
    const p = pricing();
    const a = await seedOrder(h.db, "pending");
    const b = await seedOrder(h.db, "pending");
    const [g] = await h.db.insert(s.customerGroups).values({ name: `g${seq}`, filters: [] } as never).returning();
    await h.db.insert(s.customerGroupMembers).values({ groupId: g!.id, userId: a.user.id } as never);
    const grp = await coupon({ customerGroupId: g!.id });
    await expect(p.validatePublicCode(grp.code, { subtotal: 50, userId: b.user.id })).rejects.toThrow("isn't available for your account");
    await expect(p.validatePublicCode(grp.code, { subtotal: 50, userId: null })).rejects.toThrow("isn't available for your account");
    await p.validatePublicCode(grp.code, { subtotal: 50, userId: a.user.id });

    const once = await coupon({ maxPerUser: 1 });
    await h.db.insert(s.payments).values({ orderId: a.order.id, organizationId: a.org.id, method: "etransfer", status: "pending_verification", amount: "20.00", surchargeAmount: "0.00" } as never);
    await h.db.update(s.orders).set({ pricingSnapshot: { pendingRedemptions: [{ couponPublicId: once.id }] } }).where(eq(s.orders.id, a.order.id));
    await expect(p.validatePublicCode(once.code, { subtotal: 50, userId: a.user.id })).rejects.toThrow("order waiting for payment");
    await p.validatePublicCode(once.code, { subtotal: 50, userId: b.user.id });
    await h.db.insert(s.couponRedemptions).values({ couponId: once.id, userId: b.user.id, orderId: b.order.id, amountApplied: "5.00" } as never);
    await expect(p.validatePublicCode(once.code, { subtotal: 50, userId: b.user.id })).rejects.toThrow("already used this coupon");

    const first = await coupon({ kind: "first_order", config: { kind: "first_order", mode: "fixed" } });
    const fresh = await seedOrder(h.db, "pending");
    await p.validatePublicCode(first.code, { subtotal: 50, userId: fresh.user.id });
    await h.db.update(s.orders).set({ pricingSnapshot: { pendingRedemptions: [{ couponPublicId: first.id }] } }).where(eq(s.orders.id, a.order.id));
    await expect(p.validatePublicCode(first.code, { subtotal: 50, userId: a.user.id })).rejects.toThrow("first-order offer is already on an order waiting");
    await h.db.update(s.payments).set({ status: "paid" }).where(eq(s.payments.orderId, a.order.id));
    expect(await hasPaidOrder(h.db, a.user.id)).toBe(true);
    expect(await hasPaidOrder(h.db, fresh.user.id)).toBe(false);
    await expect(p.validatePublicCode(first.code, { subtotal: 50, userId: a.user.id })).rejects.toThrow("only valid on your first order");
  });

  it("a staff code rides on top of an exclusive coupon, one per order, and dies with its issuer's allowance", async () => {
    const staff = await seedOrder(h.db, "pending");
    await h.db.update(s.users).set({ role: "admin", status: "active" }).where(eq(s.users.id, staff.user.id));
    const day = new Date().toISOString().slice(0, 10);
    const rc = await coupon({ kind: "rep_code", valueAmount: "8.00", ownerUserId: staff.user.id, istDate: day });
    const rc2 = await coupon({ kind: "rep_code", valueAmount: "8.00", ownerUserId: staff.user.id, istDate: day });
    const big = await coupon({ valueAmount: "20.00" });
    const r = await pricing().resolveBestCoupons({ subtotal: 100, userId: null, paymentMethodId: null, manualCodes: [big.code, rc.code, rc2.code] });
    expect(r.redemptions.map((x) => x.amount)).toEqual([20, 8]);
    expect(r.manualErrors).toEqual([{ code: rc2.code, error: "Only one staff code per order" }]);
    const off = await pricing(policy({ [staff.user.id]: { active: false } } as never)).resolveBestCoupons({ subtotal: 100, userId: null, paymentMethodId: null, manualCodes: [rc.code] });
    expect(off.manualErrors[0]!.error).toBe("This code is no longer valid");
    expect(await pricing().repUsesToday(staff.user.id, day)).toBe(2);
  });

  it("the lane: strict refuses a bad typed code and a rep line, lenient reports; a rep discount is capped and needs its owner", async () => {
    const p = pricing();
    const rep = await seedOrder(h.db, "pending");
    const day = new Date().toISOString().slice(0, 10);
    const daily = await coupon({ kind: "rep_daily", valueAmount: null, capPct: "10.00", capAmount: "30.00", ownerUserId: rep.user.id, istDate: day, maxRedemptions: 3 });
    const base = { postCatalog: 100, userId: null, paymentMethodId: null };
    await expect(applyDiscountLaneWith(p, { ...base, manualCode: "zzz", strict: true })).rejects.toThrow("ZZZ: Invalid coupon code");
    const lenient = await applyDiscountLaneWith(p, { ...base, manualCode: "zzz", strict: false });
    expect(lenient.best.manualErrors).toHaveLength(1);
    const ok = await applyDiscountLaneWith(p, { ...base, strict: true, rep: { code: daily.code, requestedAmount: 25, actorId: rep.user.id } });
    expect(ok.rep!.amount).toBe(10);
    await expect(applyDiscountLaneWith(p, { ...base, strict: true, rep: { code: daily.code, requestedAmount: 25, actorId: "usr_other" } })).rejects.toThrow("not yours to apply");
    await expect(applyDiscountLaneWith(p, { ...base, strict: true, rep: { code: daily.code, requestedAmount: 25, actorId: null } })).rejects.toThrow("requires an acting staff member");
    const quiet = await applyDiscountLaneWith(p, { ...base, strict: false, rep: { code: daily.code, requestedAmount: 25, actorId: "usr_other" } });
    expect(quiet.rep).toBeNull();
  });
});

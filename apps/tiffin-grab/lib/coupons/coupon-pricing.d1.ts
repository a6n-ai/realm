import { ValidationError } from "@foundry/commons";
import { round2 } from "@foundry/commons/util/money";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DiscountPolicy } from "@/db/schema/types";
import { hasPaidOrder } from "@/lib/orders/paid-history.d1";
import type { PricingLine } from "@/lib/pricing/types";
import { isStaffRole } from "@/lib/roles";
import { CouponError, type CouponErrorCode } from "./coupon-error";
import type { Best, CouponLane } from "./discount-lane-core";
import { repAllowanceFor } from "./rep-allowance-for";
import { resolveDiscount } from "./resolve-discount";
import { couponStatus } from "./status";

export type D1Coupon = typeof s.coupons.$inferSelect;

export interface BestCouponsResult extends Best<D1Coupon> {
  manualError?: string;
  manualErrorCode?: CouponErrorCode;
  manualErrors: { code: string; error: string; errorCode?: CouponErrorCode }[];
  notApplied: { code: string; reason: string }[];
}

type PublicCtx = { subtotal: number; foodCategory?: string; userId?: string | null; paymentMethodId?: string | null };
type Rejection = { message: string; errorCode?: CouponErrorCode };

const MAX_MANUAL_CODES = 5;
const GROUP_ONLY_ERROR = "This code isn't available for your account";
const num = (v: string | null): number => (v == null ? 0 : Number(v));

function normalizeCodes(...lists: (readonly (string | null | undefined)[] | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const list of lists) for (const c of list ?? []) {
    const code = c?.trim().toUpperCase();
    if (code && !out.includes(code)) out.push(code);
  }
  return out.slice(0, MAX_MANUAL_CODES);
}

/**
 * Pricing-time coupon reads: which codes apply and what they take off. Reads only; the redemption itself is the guarded batch in
 * coupon-redeem.d1, so a stale read here costs a clean rejection at redeem time, never a double use.
 */
export function createCouponPricing(db: Db, deps: { discountPolicy: () => Promise<DiscountPolicy>; now?: () => number }): CouponLane<string, D1Coupon, BestCouponsResult> & {
  validatePublicCode(code: string, ctx: PublicCtx): Promise<PricingLine>;
  repUsesToday(ownerUserId: string, istDate: string): Promise<number>;
  /** Shared with the coupon browse list and lookups. */
  loadByCode(code: string): Promise<D1Coupon>;
  windowError(c: D1Coupon): string | null;
  groupAccessError(c: D1Coupon, userId: string | null | undefined): Promise<boolean>;
  userEligibilityError(c: D1Coupon, userId: string): Promise<string | null>;
} {
  const now = () => deps.now?.() ?? Date.now();

  async function loadByCode(code: string): Promise<D1Coupon> {
    const [coupon] = await db.select().from(s.coupons).where(sql`upper(${s.coupons.code}) = ${code.trim().toUpperCase()}`).limit(1);
    if (!coupon || !coupon.active) throw new CouponError("Invalid coupon code", "invalid_code");
    return coupon;
  }

  function windowError(c: D1Coupon): string | null {
    const status = couponStatus(c, now());
    if (status === "scheduled") return "This coupon is not active yet";
    if (status === "expired") return "This coupon has expired";
    return null;
  }

  // A group-only coupon is usable by that group's members and nobody else (no user = no).
  async function groupAccessError(c: D1Coupon, userId: string | null | undefined): Promise<boolean> {
    if (c.customerGroupId == null) return false;
    if (userId == null) return true;
    const [m] = await db.select({ id: s.customerGroupMembers.id }).from(s.customerGroupMembers)
      .where(and(eq(s.customerGroupMembers.groupId, c.customerGroupId), eq(s.customerGroupMembers.userId, userId))).limit(1);
    return !m;
  }

  // A staff code dies with its issuer's allowance: switching a rep off, or staff discounts off, also stops the codes already handed out.
  async function issuerStillAllowed(c: D1Coupon): Promise<boolean> {
    if (c.ownerUserId == null) return false;
    const [owner] = await db.select({ id: s.users.id, role: s.users.role, status: s.users.status }).from(s.users).where(eq(s.users.id, c.ownerUserId)).limit(1);
    if (!owner || owner.status !== "active" || !isStaffRole(owner.role)) return false;
    return repAllowanceFor(await deps.discountPolicy(), owner.id) != null;
  }

  const userRedemptionCount = async (couponId: string, userId: string) =>
    (await db.all<{ n: number }>(sql`select count(*) as n from coupon_redemptions where coupon_id = ${couponId} and user_id = ${userId}`))[0]!.n;

  // Coupons ride on an order until its payment is verified. Once the customer says they paid (pending_verification) the code is spoken
  // for; an abandoned checkout still awaiting payment does not hold it, so retrying that checkout keeps the code.
  const heldByUnpaidOrders = async (c: D1Coupon, userId: string) =>
    (await db.all<{ n: number }>(sql`
      select count(distinct o.id) as n from orders o join payments p on p.order_id = o.id
      where o.user_id = ${userId} and o.status <> 'cancelled' and p.status = 'pending_verification'
        and exists (select 1 from json_each(coalesce(json_extract(o.pricing_snapshot, '$.pendingRedemptions'), '[]')) r where json_extract(r.value, '$.couponPublicId') = ${c.id})`))[0]!.n;

  // "No paid order yet" alone would let two unpaid orders each take a first-order coupon and both be paid.
  // Unpaid card checkouts are cancelled when their link expires, which frees the offer.
  async function firstOrderHeldByUnpaidOrder(userId: string): Promise<boolean> {
    const rows = await db.all(sql`
      select 1 from orders o
      where o.user_id = ${userId} and o.status <> 'cancelled'
        and exists (select 1 from json_each(coalesce(json_extract(o.pricing_snapshot, '$.pendingRedemptions'), '[]')) r
                    join coupons c on c.id = json_extract(r.value, '$.couponPublicId') where c.kind = 'first_order') limit 1`);
    return rows.length > 0;
  }

  async function userEligibilityError(c: D1Coupon, userId: string): Promise<string | null> {
    if (c.maxPerUser != null) {
      const used = await userRedemptionCount(c.id, userId);
      if (used >= c.maxPerUser) return "You have already used this coupon";
      if (used + (await heldByUnpaidOrders(c, userId)) >= c.maxPerUser) return "You have already used this coupon on an order waiting for payment";
    }
    if (c.kind === "first_order") {
      if (await hasPaidOrder(db, userId)) return "This coupon is only valid on your first order";
      if (await firstOrderHeldByUnpaidOrder(userId)) return "Your first-order offer is already on an order waiting for payment";
    }
    return null;
  }

  async function publicEligibilityError(c: D1Coupon, ctx: PublicCtx): Promise<Rejection | null> {
    const no = (message: string, errorCode?: CouponErrorCode): Rejection => ({ message, errorCode });
    if (c.kind === "rep_daily") return no("This code cannot be used here");
    // The order's customer, never the staff actor placing it.
    if (await groupAccessError(c, ctx.userId)) return no(GROUP_ONLY_ERROR);
    if (c.kind === "rep_code" && !(await issuerStillAllowed(c))) return no("This code is no longer valid");
    const w = windowError(c);
    if (w) return no(w);
    if (c.minSubtotal != null && ctx.subtotal < num(c.minSubtotal)) {
      const short = num(c.minSubtotal) - ctx.subtotal;
      return no(`Add $${short.toFixed(2)} more to use this code (plans of $${num(c.minSubtotal).toFixed(2)} or more). More weeks or days gets you there.`);
    }
    if (c.planTypes.length && (!ctx.foodCategory || !c.planTypes.includes(ctx.foodCategory))) return no("This coupon is not valid for the selected plan");
    if (c.allowedPaymentMethods.length && (!ctx.paymentMethodId || !c.allowedPaymentMethods.includes(ctx.paymentMethodId))) {
      return no("This coupon is not valid for the selected payment method", "payment_method");
    }
    if (c.maxRedemptions != null && c.redemptionCount >= c.maxRedemptions) return no("This coupon has been fully redeemed");
    const user = ctx.userId != null ? await userEligibilityError(c, ctx.userId) : null;
    return user ? no(user) : null;
  }

  // Discounts a rep has given on an allowance day: uses of their daily coupon plus codes they issued. One count, so the two lanes share the budget.
  async function repUsesToday(ownerUserId: string, istDate: string): Promise<number> {
    const [row] = await db.select({ n: sql<number>`cast(coalesce(sum(case when ${s.coupons.kind} = 'rep_daily' then ${s.coupons.redemptionCount} else 1 end), 0) as int)` })
      .from(s.coupons).where(and(eq(s.coupons.ownerUserId, ownerUserId), eq(s.coupons.istDate, istDate), inArray(s.coupons.kind, ["rep_daily", "rep_code"])));
    return row?.n ?? 0;
  }

  async function validatePublicCode(code: string, ctx: PublicCtx): Promise<PricingLine> {
    const coupon = await loadByCode(code);
    const err = await publicEligibilityError(coupon, ctx);
    if (err) throw new CouponError(err.message, err.errorCode);
    return resolveDiscount(coupon, ctx);
  }

  // Best = largest discount: an exclusive coupon is used alone, stackable ones all combine. Discounts are non-negative, so the only
  // candidate sets are all-stackable and each exclusive alone. rep_daily is excluded here (see validateRepCoupon).
  async function resolveBestCoupons(ctx: { subtotal: number; foodCategory?: string; userId: string | null; paymentMethodId: string | null; manualCode?: string | null; manualCodes?: readonly string[] | null }): Promise<BestCouponsResult> {
    const pub: PublicCtx = { subtotal: ctx.subtotal, foodCategory: ctx.foodCategory, userId: ctx.userId, paymentMethodId: ctx.paymentMethodId };
    const autoRows = await db.select().from(s.coupons).where(and(eq(s.coupons.active, true), eq(s.coupons.autoApply, true), sql`${s.coupons.kind} <> 'rep_daily'`));

    type Candidate = { coupon: D1Coupon; line: PricingLine };
    const candidates: Candidate[] = [];
    for (const coupon of autoRows) {
      if (await publicEligibilityError(coupon, pub)) continue;
      candidates.push({ coupon, line: resolveDiscount(coupon, pub) });
    }

    // A failure is reported per typed code rather than thrown, so the rest still resolve. A staff code stays out of the optimizer: it goes
    // on top of whatever set wins, and only one rides an order.
    const manualErrors: BestCouponsResult["manualErrors"] = [];
    const typed: D1Coupon[] = [];
    let staffCode: D1Coupon | null = null;
    for (const code of normalizeCodes([ctx.manualCode], ctx.manualCodes)) {
      try {
        const coupon = await loadByCode(code);
        const err = await publicEligibilityError(coupon, pub);
        if (err) {
          manualErrors.push({ code, error: err.message, ...(err.errorCode && { errorCode: err.errorCode }) });
        } else if (coupon.kind === "rep_code") {
          if (staffCode) manualErrors.push({ code, error: "Only one staff code per order" });
          else staffCode = coupon;
        } else {
          typed.push(coupon);
          if (!candidates.some((c) => c.coupon.id === coupon.id)) candidates.push({ coupon, line: resolveDiscount(coupon, pub) });
        }
      } catch (e) {
        manualErrors.push({ code, error: e instanceof Error ? e.message : "Invalid coupon code", ...(e instanceof CouponError && e.errorCode && { errorCode: e.errorCode }) });
      }
    }

    const sets: Candidate[][] = [];
    const stackables = candidates.filter((c) => c.coupon.stackable);
    if (stackables.length) sets.push(stackables);
    for (const ex of candidates.filter((c) => !c.coupon.stackable)) sets.push([ex]);

    let best: { lines: PricingLine[]; redemptions: { coupon: D1Coupon; amount: number }[]; discount: number } = { lines: [], redemptions: [], discount: 0 };
    for (const set of sets) {
      let remaining = ctx.subtotal;
      const lines: PricingLine[] = [];
      const redemptions: { coupon: D1Coupon; amount: number }[] = [];
      for (const { coupon, line } of set) {
        const amount = Math.min(line.amount, remaining);
        // A zero-benefit coupon would burn a redemption and a maxPerUser allowance and write a $0 ledger debit for nothing.
        if (amount <= 0) continue;
        lines.push({ ...line, amount });
        redemptions.push({ coupon, amount });
        remaining = round2(remaining - amount);
      }
      const discount = round2(ctx.subtotal - remaining);
      if (discount > best.discount) best = { lines, redemptions, discount };
    }

    // Staff codes stack on any coupon, exclusive ones included; the percent ceiling is judged against what the customer still pays after them.
    if (staffCode) {
      const line = resolveDiscount(staffCode, { ...pub, subtotal: round2(ctx.subtotal - best.discount) });
      if (line.amount > 0) {
        best.lines.push(line);
        best.redemptions.push({ coupon: staffCode, amount: line.amount });
      }
    }

    const won = best.redemptions.map((r) => r.coupon.code).filter((c) => c !== staffCode?.code);
    const notApplied = typed.filter((c) => !best.redemptions.some((r) => r.coupon.id === c.id)).map((c) => ({
      code: c.code,
      reason: won.length ? `Can't be combined with ${won.join(", ")}, which saves more` : "Gives no discount on this order",
    }));
    return { lines: best.lines, redemptions: best.redemptions, manualError: manualErrors[0]?.error, manualErrorCode: manualErrors[0]?.errorCode, manualErrors, notApplied };
  }

  async function validateRepCoupon(code: string, ctx: { subtotal: number; requestedAmount: number; actorId: string; foodCategory?: string; userId: string | null }): Promise<PricingLine> {
    const coupon = await loadByCode(code);
    if (coupon.kind !== "rep_daily") throw new ValidationError("Not a rep coupon");
    if (coupon.ownerUserId == null || coupon.ownerUserId !== ctx.actorId) throw new ValidationError("This coupon is not yours to apply");
    const w = windowError(coupon);
    if (w) throw new ValidationError(w);
    // The atomic guard in redeem is authoritative under concurrency; this is the clean up-front rejection once the rep has spent the day's budget.
    if (coupon.maxRedemptions != null) {
      const used = coupon.istDate ? await repUsesToday(coupon.ownerUserId, coupon.istDate) : coupon.redemptionCount;
      if (used >= coupon.maxRedemptions) throw new ValidationError("You have reached today's discount limit");
    }
    return resolveDiscount(coupon, ctx);
  }

  return { validatePublicCode, resolveBestCoupons, validateRepCoupon, repUsesToday, loadByCode, windowError, groupAccessError, userEligibilityError };
}

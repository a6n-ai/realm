import { round2 } from "@foundry/commons/util/money";
import { ValidationError } from "@foundry/commons";
import type { PricingLine } from "@/lib/pricing/types";

export type RepDiscountInput<U> = { code: string; requestedAmount: number; actorId: U | null };

export type Best<C> = { lines: PricingLine[]; redemptions: { coupon: C; amount: number }[]; manualErrors: { code: string; error: string }[] };

/** The two coupon lookups the lane needs; each database supplies its own. */
export interface CouponLane<U, C, B extends Best<C>> {
  resolveBestCoupons(ctx: { subtotal: number; foodCategory?: string; userId: U | null; paymentMethodId: string | null; manualCode?: string | null; manualCodes?: readonly string[] | null }): Promise<B>;
  validateRepCoupon(code: string, ctx: { subtotal: number; requestedAmount: number; actorId: U; foodCategory?: string; userId: U | null }): Promise<PricingLine>;
}

export type DiscountLaneResult<C, B> = { best: B; lines: PricingLine[]; applied: { coupon: C; amount: number }[]; rep: PricingLine | null; error?: string };

const ONE_STAFF_DISCOUNT = "Only one staff discount per order: remove the staff code or the rep discount";

/**
 * Coupons then the rep discount, resolved against the post-catalog subtotal: the one lane createOrder (strict: rejects) and the staff price
 * preview (lenient: reports) both price through. Coins come after, sized with coinLimits.
 */
export async function applyDiscountLaneWith<U, C extends { kind: string; name: string; code: string }, B extends Best<C>>(
  lane: CouponLane<U, C, B>,
  args: { postCatalog: number; foodCategory?: string; userId: U | null; paymentMethodId: string | null; manualCode?: string | null; manualCodes?: readonly string[] | null; rep?: RepDiscountInput<U>; strict: boolean },
): Promise<DiscountLaneResult<C, B>> {
  const { postCatalog, strict } = args;
  const best = await lane.resolveBestCoupons({
    subtotal: postCatalog, foodCategory: args.foodCategory, userId: args.userId, paymentMethodId: args.paymentMethodId, manualCode: args.manualCode, manualCodes: args.manualCodes,
  });
  if (strict && best.manualErrors[0]) throw new ValidationError(`${best.manualErrors[0].code}: ${best.manualErrors[0].error}`);

  const lines: PricingLine[] = [];
  const applied: { coupon: C; amount: number }[] = [];
  const remaining = () => Math.max(0, round2(postCatalog - lines.reduce((sum, a) => sum + a.amount, 0)));
  for (const r of best.redemptions) {
    const amount = Math.min(r.amount, remaining());
    if (amount <= 0) continue;
    lines.push({ label: `${r.coupon.name} (${r.coupon.code})`, amount });
    applied.push({ coupon: r.coupon, amount });
  }

  const result: DiscountLaneResult<C, B> = { best, lines, applied, rep: null };
  const { rep } = args;
  if (rep && (strict || rep.actorId != null)) {
    if (best.redemptions.some((r) => r.coupon.kind === "rep_code")) {
      if (strict) throw new ValidationError(ONE_STAFF_DISCOUNT);
      result.error = ONE_STAFF_DISCOUNT;
    } else if (rep.actorId == null) {
      throw new ValidationError("A rep discount requires an acting staff member");
    } else {
      try {
        const line = await lane.validateRepCoupon(rep.code, { subtotal: remaining(), requestedAmount: rep.requestedAmount, actorId: rep.actorId, foodCategory: args.foodCategory, userId: args.userId });
        if (line.amount > 0) {
          lines.push(line);
          result.rep = line;
        }
      } catch (e) {
        if (strict) throw e;
      }
    }
  }
  return result;
}

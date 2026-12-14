import { round2 } from "@foundry/commons/util/money";
import type { PricingLine } from "@/lib/pricing/types";

export interface ResolveContext {
  subtotal: number;
  foodCategory?: string;
  requestedAmount?: number;
}

type Money = string | null;
/** What a discount is worked out from: both databases' coupon rows fit, so one rule serves both. */
export type DiscountCoupon = {
  kind: string; name: string; code: string;
  valuePct: Money; valueAmount: Money; capPct: Money; capAmount: Money;
  config: { kind: string; mode?: string } | null;
};

const num = (v: Money): number => (v == null ? 0 : Number(v));
const mode = (c: DiscountCoupon): "percentage" | "fixed" => (c.config?.kind === "first_order" && c.config.mode === "percentage" ? "percentage" : "fixed");

/** The discount a coupon gives on `subtotal`, never below 0 or above the subtotal. */
export function resolveDiscount(coupon: DiscountCoupon, ctx: ResolveContext): PricingLine {
  const { subtotal } = ctx;
  let magnitude = 0;
  switch (coupon.kind) {
    case "percentage":
      magnitude = round2((subtotal * num(coupon.valuePct)) / 100);
      break;
    case "fixed":
      magnitude = Math.min(num(coupon.valueAmount), subtotal);
      break;
    case "first_order":
      magnitude = mode(coupon) === "percentage" ? round2((subtotal * num(coupon.valuePct)) / 100) : Math.min(num(coupon.valueAmount), subtotal);
      break;
    case "free_delivery":
      // Placeholder: resolves to $0 until a discrete delivery line exists.
      magnitude = 0;
      break;
    case "rep_daily": {
      const ceilings: number[] = [];
      if (ctx.requestedAmount != null) ceilings.push(ctx.requestedAmount);
      if (coupon.capPct != null) ceilings.push(round2((subtotal * num(coupon.capPct)) / 100));
      if (coupon.capAmount != null) ceilings.push(num(coupon.capAmount));
      magnitude = ceilings.length ? Math.min(...ceilings) : 0;
      break;
    }
    case "rep_code": {
      // The amount was fixed at issue; the percent ceiling can only be judged against the cart.
      const pctCeiling = coupon.capPct != null ? round2((subtotal * num(coupon.capPct)) / 100) : Infinity;
      magnitude = Math.min(num(coupon.valueAmount), pctCeiling);
      break;
    }
  }
  const amount = Math.max(0, Math.min(round2(magnitude), subtotal));
  return { label: `${coupon.name} (${coupon.code})`, amount };
}

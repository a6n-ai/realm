export const COUPON_REFUSALS = ["coupon_unknown", "coupon_not_started", "coupon_expired", "coupon_minimum", "coupon_limit", "coupon_used", "coupon_first_order", "coupon_not_valid", "coupon_rate"] as const;
// Codes a customer may try in an hour, checks and orders together: enough to fix a typo, too few to guess a code.
export const COUPON_TRIES = 20;
export type CouponRefusal = (typeof COUPON_REFUSALS)[number];

/** pct is percent x100 (1000 = 10%); amount is fils. Exactly one is set. minOrder is fils, 0 for none. */
export type CouponTerms = { pct: number | null; amount: number | null; minOrder: number };

/**
 * What a coupon takes off, in fils, on top of the automatic discounts. `price` is what `priceOrder` returned:
 * `gross` before any discount, `discount` the automatic ones, `total` after them. All the discounts together stay under the cap
 * (percent x100 of gross, null for no cap), so the coupon gets only the room the automatic ones left.
 * A coupon with no room left gives nothing, and is refused rather than recorded as a use.
 */
export function couponOff(terms: CouponTerms, price: { gross: number; discount: number; total: number }, capPct: number | null): { ok: true; off: number } | { ok: false; code: "coupon_minimum" | "coupon_not_valid" } {
  const base = price.total;
  if (base < terms.minOrder) return { ok: false, code: "coupon_minimum" };
  const wanted = terms.pct !== null ? Math.round((base * terms.pct) / 10_000) : Math.min(terms.amount ?? 0, base);
  const room = Math.max(0, (capPct === null ? price.gross : Math.floor((price.gross * capPct) / 10_000)) - price.discount);
  const off = Math.min(wanted, room, base);
  return off > 0 ? { ok: true, off } : { ok: false, code: "coupon_not_valid" };
}

/** Plain words for the customer; `minAed` is the order's least total after discounts. */
export function refusalText(code: CouponRefusal, minAed?: number): string {
  switch (code) {
    case "coupon_unknown":
      return "That code is not valid.";
    case "coupon_not_started":
      return "That code cannot be used yet.";
    case "coupon_expired":
      return "That code has expired.";
    case "coupon_minimum":
      return minAed ? `This code needs an order of at least AED ${minAed.toLocaleString("en-US", { maximumFractionDigits: 2 })}.` : "Your order is below the minimum for this code.";
    case "coupon_limit":
      return "That code has been used up.";
    case "coupon_used":
      return "You have already used that code.";
    case "coupon_first_order":
      return "That code is for a first order only.";
    case "coupon_not_valid":
      return "That code does not apply to this order.";
    case "coupon_rate":
      return "Too many tries. Try again in an hour.";
  }
}

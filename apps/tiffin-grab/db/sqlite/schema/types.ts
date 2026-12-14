
// Leaf: imports nothing from db/schema, so tables can share these types without import cycles.
export const COUPON_KINDS = ["percentage", "fixed", "free_delivery", "first_order", "rep_daily", "rep_code"] as const;
type CouponKind = (typeof COUPON_KINDS)[number];

// Admin discount governance blob, stored in app.discount_policy.
export interface DiscountPolicy {
  enabledKinds: CouponKind[];
  repDaily: {
    enabled: boolean;
    defaultCapPct: number;
    defaultCapAmount: number;
    // How many times a rep may apply their daily coupon that day (snapshotted onto the minted coupon's maxRedemptions).
    defaultDailyUses: number;
    // How long a code a staff member generates for a customer stays usable.
    codeValidityHours: number;
    perRep: Record<string, { capPct?: number; capAmount?: number; dailyUses?: number; active: boolean }>;
  };
}

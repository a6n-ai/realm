import type { couponKind } from "@/db/d1/schema/coupons";

export type CouponKind = (typeof couponKind.enumValues)[number];

export type CouponConfig =
  | { kind: "percentage" }
  | { kind: "fixed" }
  | { kind: "free_delivery" }
  | { kind: "first_order"; mode: "percentage" | "fixed" }
  | { kind: "rep_daily" }
  | { kind: "rep_code" };

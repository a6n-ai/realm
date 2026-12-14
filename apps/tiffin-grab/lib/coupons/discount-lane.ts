import { couponsService, type BestCouponsResult } from "@/lib/coupons/coupons.service";
import type { coupons } from "@/db/schema";
import { applyDiscountLaneWith, type DiscountLaneResult as Result, type RepDiscountInput as Rep } from "./discount-lane-core";

type Coupon = typeof coupons.$inferSelect;

export type RepDiscountInput = Rep<bigint>;
export type DiscountLaneResult = Result<Coupon, BestCouponsResult>;

/** The Postgres lane; the D1 one binds `applyDiscountLaneWith` to its own coupon lookups. */
export function applyDiscountLane(args: Parameters<typeof applyDiscountLaneWith<bigint, Coupon, BestCouponsResult>>[1]): Promise<DiscountLaneResult> {
  return applyDiscountLaneWith<bigint, Coupon, BestCouponsResult>(couponsService, args);
}

// The staff order form's server pieces with the PG names and arguments: the global db and the seams the D1 services leave outside the database are bound here.
import { db } from "@/db/d1/client";
import { createCouponPricing, type BestCouponsResult, type D1Coupon } from "@/lib/coupons/coupon-pricing.d1";
import { applyDiscountLaneWith, type DiscountLaneResult } from "@/lib/coupons/discount-lane-core";
import { listAvailableCoupons, type AvailableCoupon } from "@/lib/coupons/coupons.service.d1";
import { assertInquiriesVisible as assertInquiriesVisibleD1 } from "@/lib/inquiries/inquiries.service.d1";
import type { Visible } from "@/lib/tenant/org-scope.d1";
import { dropOffsFor as dropOffsForD1 } from "@/lib/deliveries/address-drop-off.service.d1";
import { runningPlans as runningPlansD1, earliestNewPlanStart as earliestD1, type RunningPlan } from "@/lib/orders/order-window.d1";
import { loadOrderCostingD1 } from "@/lib/pricing/meal-cost.d1";
import { createAddressServiceD1, addressScopeFor } from "@/lib/services/addresses.service.d1";
import { getDefaultOrgId as getDefaultOrgIdD1 } from "@/lib/services/organizations.service.d1";
import { getDiscountPolicyD1, getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { priceWithTaxUsing } from "@/lib/tax/checkout-taxes-core";
import { taxDepsD1 } from "@/lib/tax/tax-deps.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { stripeRuntime } from "@/lib/payments/stripe.d1";
import { publicWriteRefusalD1 } from "@/lib/auth/public-write-guard.d1";
import { findZoneWith } from "@/lib/catalog/zone-match.d1";
import { geocodeAddress } from "@/lib/catalog/serviceable.d1";
import { zoneEnvD1 } from "@/lib/orders/create-order.wiring.d1";
import { ValidationError } from "@foundry/commons";

export type { AvailableCoupon, RunningPlan };
export const getDefaultOrgId = () => getDefaultOrgIdD1(db);
export const loadOrderCosting = (mealSizeId: string, tiffinCount: number) => loadOrderCostingD1(db, mealSizeId, tiffinCount);
export const getTrialSettings = (orgId?: string | null, foodCategory = "tiffin") => getTrialSettingsD1(db, orgId ?? null, foodCategory);
export const runningPlans = (userId: string, foodCategory: string) => runningPlansD1(db, userId, foodCategory);
export const earliestNewPlanStart = (userId: string, foodCategory: string, excludeOrderId?: string) => earliestD1(db, userId, foodCategory, excludeOrderId);
export const dropOffsFor = (addressIds: string[]) => dropOffsForD1(db, addressIds);
export const listSavedAddresses = (userId: string, orgId: string | null) => createAddressServiceD1(db, { zoneFor: async () => null }).list({ userId, orgId });
export { addressScopeFor };

const lane = () => createCouponPricing(db, { discountPolicy: () => getDiscountPolicyD1(db) });
export const applyDiscountLane = (args: Parameters<typeof applyDiscountLaneWith<string, D1Coupon, BestCouponsResult>>[1]): Promise<DiscountLaneResult<D1Coupon, BestCouponsResult>> => applyDiscountLaneWith<string, D1Coupon, BestCouponsResult>(lane(), args);
export const listAvailable = (userId: string | null) => listAvailableCoupons(db, { discountPolicy: () => getDiscountPolicyD1(db) }, userId);
export const priceWithTax = (args: Omit<Parameters<typeof priceWithTaxUsing>[1], "cache"> & { cache?: boolean }) => priceWithTaxUsing(taxDepsD1(db, { runtime: stripeRuntime }), args as never);
export const settingsTimezone = async () => (await getAppSettingsD1(db)).timezone;
export const assertInquiriesVisible = (ids: readonly string[], visible: Visible) => assertInquiriesVisibleD1(db, ids, visible);
export const findZone = (zones: Parameters<typeof findZoneWith>[1], at: Parameters<typeof findZoneWith>[2], orgId?: string | null) => findZoneWith(zoneEnvD1(db, geocodeAddress), zones as never, at, orgId);
export const publicWriteRefusal = (bucket: string, captchaToken: string | null | undefined, perHour: number) => publicWriteRefusalD1(db, bucket, captchaToken, perHour);
export const guardPublicWrite = async (bucket: string, captchaToken: string | null | undefined, perHour: number) => {
  const refusal = await publicWriteRefusal(bucket, captchaToken, perHour);
  if (refusal) throw new ValidationError(refusal);
};

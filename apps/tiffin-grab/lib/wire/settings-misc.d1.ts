import { db } from "@/db/d1/client";
import { listAvailableCoupons } from "@/lib/coupons/coupons.service.d1";
import { reviewsD1 } from "@/lib/landing/reviews.d1";
import { integrationsConfigStore as integrationsStoreD1 } from "@/lib/payments/integrations-config.d1";
import { assertLinkableCouponD1, createPromotionD1, listAllPromotionsD1, readPromotionD1, updatePromotionD1, type PromotionValues } from "@/lib/promotions/promotions.service.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { getDiscountPolicyD1 } from "@/lib/settings/settings.d1";
import type { Brand } from "@/lib/brand";
export type { Promotion } from "@/lib/promotions/promotions.service.d1";
/** Settings readers with the same names and arguments as the Postgres modules, bound to the Worker's D1 database. */
export const integrationsConfigStore = integrationsStoreD1(db);
export const promotionsService = {
  listAll: (site: Brand) => listAllPromotionsD1(db, site),
  read: (id: string) => readPromotionD1(db, id),
  assertLinkableCoupon: (code: string, endsAt: number | null = null) => assertLinkableCouponD1(db, code, endsAt),
  create: async (values: PromotionValues & { title: string }) => createPromotionD1(db, values, await currentUserId()),
  update: async (id: string, values: PromotionValues) => updatePromotionD1(db, id, values, await currentUserId()),
};
export const couponsService = { listAvailable: () => listAvailableCoupons(db, { discountPolicy: () => getDiscountPolicyD1(db) }, undefined) };
const reviews = () => reviewsD1(db);
export const cachedReviewsSummary = (placeId: string) => reviews().cachedReviewsSummary(placeId);
export const reviewsAccess = () => reviews().reviewsAccess();

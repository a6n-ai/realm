import type { Db } from "@/db/d1/client";
import type { Brand } from "@/lib/brand";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { listAvailableCoupons, type AvailableCoupon } from "@/lib/coupons/coupons.service.d1";
import { listLivePromotionsD1, type Promotion } from "@/lib/promotions/promotions.service.d1";
import { publicApiCache } from "@/lib/landing/site-state";
import { getAppSettingsD1, getDiscountPolicyD1 } from "@/lib/settings/settings.d1";
import { PROMOS_NONE, assemblePromos } from "./promos.pure";
import type { LandingPromos } from "./promo-types";

/** Optional content: any failure reads as "no promos". Every public shell renders this, so it reads through publicApiCache. */
export async function loadLandingPromosD1(db: Db, site: Brand): Promise<LandingPromos> {
  try {
    // A failed build throws through getOrSet, so the fallback below is never cached.
    return await publicApiCache.getOrSet(`landing-promos:${site}`, () => buildLandingPromosD1(db, site));
  } catch {
    return PROMOS_NONE;
  }
}

/** Throws on failure: for callers that must not cache a fallback (the public API keeps answers for an hour). */
export async function buildLandingPromosD1(db: Db, site: Brand): Promise<LandingPromos> {
  const settings = await getAppSettingsD1(db);
  const [coupons, live, snapshot] = await Promise.all([
    listAvailableCoupons(db, { discountPolicy: () => getDiscountPolicyD1(db) }).catch(() => [] as AvailableCoupon[]),
    listLivePromotionsD1(db, site).catch(() => [] as Promotion[]),
    loadCatalogSnapshotCachedD1(db, settings).catch(() => null),
  ]);
  return assemblePromos(site, coupons, live, snapshot, settings);
}

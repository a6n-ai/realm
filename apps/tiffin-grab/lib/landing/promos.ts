import { getAppSettings } from "@/lib/wire/settings.d1";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { couponsService, type AvailableCoupon } from "@/lib/coupons/coupons.service";
import { promotionsService, type Promotion } from "@/lib/promotions/promotions.service";
import { publicApiCache } from "@/lib/landing/revalidate-site";
import type { Brand } from "@/lib/brand";
import { PROMOS_NONE, assemblePromos } from "./promos.pure";
import type { LandingPromos } from "./promo-types";

export { couponHeadline, endsLabel, ownImagePath, planPercentOff, subscribeHref, type LandingPromo, type LandingPromos, type PromoPlacement } from "./promos.pure";

/**
 * Optional content: any failure reads as "no promos". Every public shell (404s and bot probes too) renders this, so it
 * reads through publicApiCache.
 */
export async function loadLandingPromos(site: Brand): Promise<LandingPromos> {
  try {
    // A failed build throws through getOrSet, so the fallback below is never cached.
    return await publicApiCache.getOrSet(`landing-promos:${site}`, () => buildLandingPromos(site));
  } catch {
    return PROMOS_NONE;
  }
}

/** Throws on failure: for callers that must not cache a fallback (the public API keeps answers for an hour). */
export async function buildLandingPromos(site: Brand): Promise<LandingPromos> {
  const [coupons, live, snapshot, settings] = await Promise.all([
    couponsService.listAvailable().catch(() => [] as AvailableCoupon[]),
    promotionsService.listLive(site).catch(() => [] as Promotion[]),
    loadCatalogSnapshot().catch(() => null),
    getAppSettings(),
  ]);
  return assemblePromos(site, coupons, live, snapshot, settings);
}

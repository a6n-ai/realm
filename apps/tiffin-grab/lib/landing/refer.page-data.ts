import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { loadLandingPromos } from "@/lib/landing/promos";
import { menuService } from "@/lib/menu/menu.service";
import { isReferralCodeShape, normalizeReferralCode } from "@/lib/referrals/cookie";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { findReferrerByCode } from "@/lib/referrals/referrals.service";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { shapeExtras, shapeFriend } from "./refer.shape";

async function loadExtras(organizationId: string | null) {
  const [pub, settings, catalog, promos] = await Promise.all([
    menuService.getPublishedWeek("tiffin", undefined, organizationId).catch(() => null),
    getAppSettings(),
    loadCatalogSnapshot(organizationId).catch(() => null),
    loadLandingPromos("tiffingrab"),
  ]);
  return shapeExtras(pub, settings, catalog, promos);
}

export async function referPageData(organizationId: string | null) {
  const [offer, extras] = await Promise.all([loadReferralOffer(), loadExtras(organizationId)]);
  return { offer, extras };
}

export async function friendPageData(rawCode: string) {
  const code = normalizeReferralCode(rawCode);
  const [referrer, offer] = await Promise.all([isReferralCodeShape(code) ? findReferrerByCode(code) : null, loadReferralOffer()]);
  return shapeFriend(code, referrer, offer, referrer && offer.friend ? await loadLandingPromos("tiffingrab") : null);
}

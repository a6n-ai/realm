import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { loadLandingPromosD1 } from "@/lib/landing/promos.d1";
import { menuPublicD1 } from "@/lib/menu/menu-public.d1";
import { isReferralCodeShape, normalizeReferralCode } from "@/lib/referrals/cookie";
import { loadReferralOfferD1 } from "@/lib/referrals/offer.d1";
import { findReferrerByCode } from "@/lib/referrals/referrals.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeExtras, shapeFriend } from "./refer.shape";

async function loadExtrasD1(db: Db, organizationId: string | null) {
  const settings = await getAppSettingsD1(db);
  const [pub, catalog, promos] = await Promise.all([
    menuPublicD1(db).getPublishedWeek("tiffin", undefined, organizationId).catch(() => null),
    loadCatalogSnapshotCachedD1(db, settings, organizationId).catch(() => null),
    loadLandingPromosD1(db, "tiffingrab"),
  ]);
  return shapeExtras(pub, settings, catalog, promos);
}

export async function referPageDataD1(db: Db, organizationId: string | null) {
  const [offer, extras] = await Promise.all([loadReferralOfferD1(db), loadExtrasD1(db, organizationId)]);
  return { offer, extras };
}

/** A shared /refer/CODE link. An unknown or inactive code, or the friend side being off: the general page, never an error. */
export async function friendPageDataD1(db: Db, rawCode: string) {
  const code = normalizeReferralCode(rawCode);
  const [referrer, offer] = await Promise.all([isReferralCodeShape(code) ? findReferrerByCode(db, code) : null, loadReferralOfferD1(db)]);
  return shapeFriend(code, referrer, offer, referrer && offer.friend ? await loadLandingPromosD1(db, "tiffingrab") : null);
}

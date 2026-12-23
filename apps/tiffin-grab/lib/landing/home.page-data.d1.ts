import type { Db } from "@/db/d1/client";
import { catalogForCategory } from "@/lib/catalog/category-rules";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import type { PageText } from "@/lib/landing/meta";
import { loadLandingPromosD1 } from "@/lib/landing/promos.d1";
import { reviewsD1 } from "@/lib/landing/reviews.d1";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { menuPublicD1 } from "@/lib/menu/menu-public.d1";
import { loadReferralOfferD1 } from "@/lib/referrals/offer.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { homeBusinessLdFrom, homeText, shapeHome } from "./home.shape";

const indian = async (db: Db) => catalogForCategory(await loadCatalogSnapshotCachedD1(db, await getAppSettingsD1(db)));

export async function homePageTextD1(db: Db): Promise<PageText> {
  return homeText(await indian(db));
}

export async function homeBusinessLdD1(db: Db): Promise<string> {
  const [catalog, { currency }, s] = await Promise.all([indian(db), getAppSettingsD1(db), reviewsD1(db).summaryOrNull("tiffingrab")]);
  return homeBusinessLdFrom(catalog, currency, s);
}

export async function homePageDataD1(db: Db, orgId: string | null) {
  const menu = menuPublicD1(db);
  const [pub, catalog, { timezone, currency }, promos, referral, trialSettings] = await Promise.all([menu.getPublishedWeek("tiffin"), indian(db), getAppSettingsD1(db), loadLandingPromosD1(db, "tiffingrab"), loadReferralOfferD1(db), getTrialSettingsD1(db, orgId)]);
  const picks = pub ? await menu.dishPickCounts(popularSince(pub.weekStart), "tiffin").then(foldPicks) : null;
  return shapeHome({ pub, catalog, timezone, currency, promos, referral, trialSettings, picks });
}

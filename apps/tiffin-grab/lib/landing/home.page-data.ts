import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { catalogForCategory } from "@/lib/catalog/category-rules";
import type { PageText } from "@/lib/landing/meta";
import { loadLandingPromos } from "@/lib/landing/promos";
import { summaryOrNull } from "@/lib/landing/reviews";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { menuService } from "@/lib/menu/menu.service";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { homeBusinessLdFrom, homeText, shapeHome } from "./home.shape";

export async function homePageText(): Promise<PageText> {
  return homeText(catalogForCategory(await loadCatalogSnapshot()));
}

export async function homeBusinessLd(): Promise<string> {
  const [catalog, { currency }, s] = await Promise.all([loadCatalogSnapshot().then((c) => catalogForCategory(c)), getAppSettings(), summaryOrNull("tiffingrab")]);
  return homeBusinessLdFrom(catalog, currency, s);
}

export async function homePageData(orgId: string | null) {
  const [pub, catalog, { timezone, currency }, promos, referral, trialSettings] = await Promise.all([menuService.getPublishedWeek("tiffin"), loadCatalogSnapshot().then((c) => catalogForCategory(c)), getAppSettings(), loadLandingPromos("tiffingrab"), loadReferralOffer(), getTrialSettings(orgId)]);
  const picks = pub ? await menuService.dishPickCounts(popularSince(pub.weekStart), "tiffin").then(foldPicks) : null;
  return shapeHome({ pub, catalog, timezone, currency, promos, referral, trialSettings, picks });
}

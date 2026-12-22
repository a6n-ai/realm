import type { Db } from "@/db/d1/client";
import type { Brand } from "@/lib/brand";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { healthFaqsExistD1 } from "@/lib/landing/faq-data.d1";
import { loadLandingPromosD1 } from "@/lib/landing/promos.d1";

import { reviewsD1 } from "@/lib/landing/reviews.d1";
import { referHeadline } from "@/lib/referrals/headline";
import { loadReferralOfferD1 } from "@/lib/referrals/offer.d1";
import { resolveWhatsApp } from "@/lib/services/whatsapp/config.d1";
import { healthOrigin } from "@/lib/routing/apex";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { supportHoursTextD1 } from "@/lib/support/support-hours-text.d1";

const brandOf = (site: PublicSite): Brand => (site === "health" ? "healthgrab" : "tiffingrab");

export async function publicChromeDataD1(db: Db, site: PublicSite) {
  const health = site === "health";
  const [offer, promos, faq, whatsapp] = await Promise.all([health ? null : loadReferralOfferD1(db), loadLandingPromosD1(db, brandOf(site)), health ? healthFaqsExistD1(db) : true, resolveWhatsApp(brandOf(site)).catch(() => null)]);
  const sticker = promos?.sticker ?? null;
  return {
    bar: promos?.bar ?? null,
    // The dock's promotion face: the computed saving when there is one, else the promo's own badge.
    dock: sticker ? { text: sticker.sale && sticker.upToPct ? `Up to ${sticker.upToPct} off` : (sticker.savings?.headline ?? sticker.badge ?? sticker.title), code: sticker.code, href: sticker.href } : null,
    refer: offer?.on ?? false,
    referLine: offer?.on ? referHeadline(offer).replace(/\.$/, "") : null,
    pillLabel: offer?.pillLabel ?? null,
    healthHref: healthOrigin(),
    faq,
    // The chat button follows the site's WhatsApp settings; a failed read hides it rather than the page.
    whatsapp: whatsapp?.showButton ?? false,
  };
}

export async function publicFooterDataD1(db: Db, site: PublicSite) {
  const settings = await getAppSettingsD1(db);
  const [catalog, showReviews, hours] = await Promise.all([
    loadCatalogSnapshotCachedD1(db, settings).catch(() => null),
    reviewsD1(db).reviewsConnected(brandOf(site)),
    supportHoursTextD1(db).catch(() => null),
  ]);
  const zones = (catalog?.zones.filter((z) => z.active).map((z) => z.name) ?? []).sort((a, b) => a.localeCompare(b));
  return { zones, showReviews, hours };
}

export async function publicShellDataD1(db: Db, site: PublicSite) {
  const [chrome, footer, summary, { currency }] = await Promise.all([publicChromeDataD1(db, site), publicFooterDataD1(db, site), reviewsD1(db).summaryOrNull(brandOf(site)), getAppSettingsD1(db)]);
  return { site, chrome, footer, rating: summary ? { rating: summary.rating, total: summary.total } : null, currency };
}

export type PublicSite = "tiffin" | "health";

export type PublicFooterData = Awaited<ReturnType<typeof publicFooterDataD1>>;

export type PublicChromeData = Awaited<ReturnType<typeof publicChromeDataD1>>;

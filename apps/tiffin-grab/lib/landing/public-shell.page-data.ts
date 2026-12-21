import { healthOrigin } from "@/lib/routing/apex";
import type { Brand } from "@/lib/brand";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { healthFaqsExist } from "@/lib/landing/faq-data";
import { loadLandingPromos } from "@/lib/landing/promos";
import { reviewsConnected, summaryOrNull } from "@/lib/landing/reviews";
import { referHeadline } from "@/lib/referrals/headline";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { resolveWhatsApp } from "@/lib/services/whatsapp/config.d1";
import { supportHoursText } from "@/components/marketing/support-hours-line";

export type PublicSite = "tiffin" | "health";
const brandOf = (site: PublicSite): Brand => (site === "health" ? "healthgrab" : "tiffingrab");

export async function publicChromeData(site: PublicSite) {
  const health = site === "health";
  const [offer, promos, faq, whatsapp] = await Promise.all([health ? null : loadReferralOffer(), loadLandingPromos(brandOf(site)), health ? healthFaqsExist() : true, resolveWhatsApp(brandOf(site)).catch(() => null)]);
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

export async function publicFooterData(site: PublicSite) {
  const [catalog, showReviews, hours] = await Promise.all([loadCatalogSnapshot().catch(() => null), reviewsConnected(brandOf(site)), supportHoursText().catch(() => null)]);
  const zones = (catalog?.zones.filter((z) => z.active).map((z) => z.name) ?? []).sort((a, b) => a.localeCompare(b));
  return { zones, showReviews, hours };
}

export async function publicShellData(site: PublicSite) {
  const [chrome, footer, summary, { currency }] = await Promise.all([publicChromeData(site), publicFooterData(site), summaryOrNull(brandOf(site)), getAppSettings()]);
  return { site, chrome, footer, rating: summary ? { rating: summary.rating, total: summary.total } : null, currency };
}

export type PublicChromeData = Awaited<ReturnType<typeof publicChromeData>>;
export type PublicFooterData = Awaited<ReturnType<typeof publicFooterData>>;

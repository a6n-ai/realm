import { friendHeadline } from "@/components/landing/refer/friend-copy";
import type { ReferExtras } from "@/components/landing/refer/refer-types";
import { BRAND_NAME } from "@/lib/brand";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { lowestRate, shortMoney } from "@/lib/landing/live-figures";
import type { PageText } from "@/lib/landing/meta";
import { loadLandingPromos } from "@/lib/landing/promos";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { menuService } from "@/lib/menu/menu.service";
import { isReferralCodeShape, normalizeReferralCode } from "@/lib/referrals/cookie";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { findReferrerByCode } from "@/lib/referrals/referrals.service";
import { referCardPath } from "@/lib/referrals/share";
import { getAppSettings } from "@/lib/settings";

/** The food proof a stranger needs: this week's dishes, the real "from" rate and the running promotion. Each part fails soft. */
async function loadExtras(organizationId: string | null): Promise<ReferExtras> {
  const [pub, settings, catalog, promos] = await Promise.all([    menuService.getPublishedWeek("tiffin", undefined, organizationId).catch(() => null),
    getAppSettings(),
    loadCatalogSnapshot(organizationId).catch(() => null),
    loadLandingPromos("tiffingrab"),
  ]);
  const rate = catalog ? lowestRate(catalog) : null;
  const days = pub ? buildWeekBoard(pub, settings.timezone).days : [];
  const day = days.find((d) => d.today) ?? days[0] ?? null;
  const sticker = promos?.sticker;
  return {
    fromRate: rate == null ? null : shortMoney(rate, settings.currency),
    day: day ? { label: day.label, today: day.today, tiers: Object.entries(day.dishes).map(([row, dishes]) => ({ row, dishes })) } : null,
    // A coupon sticker's title is already couponHeadline + code; a staff promotion pairs its badge with its code.
    promo: sticker?.code ? (sticker.id.startsWith("coupon:") ? sticker.title : `${sticker.badge ?? sticker.title} with ${sticker.code}`) : null,
  };
}

export async function referPageData(organizationId: string | null) {
  const [offer, extras] = await Promise.all([loadReferralOffer(), loadExtras(organizationId)]);
  return { offer, extras };
}

/** A shared /refer/CODE link. An unknown or inactive code, or the friend side being off: the general page, never an error. */
export async function friendPageData(rawCode: string) {
  const code = normalizeReferralCode(rawCode);
  const [referrer, offer] = await Promise.all([isReferralCodeShape(code) ? findReferrerByCode(code) : null, loadReferralOffer()]);
  const text: PageText = { title: `Refer a friend | ${BRAND_NAME}`, description: "Home-style tiffins delivered across the GTA.", path: `/refer/${code}` };
  if (!referrer || !offer.friend) return { kind: "general" as const, offer, text, share: null };
  // A shared link previews (WhatsApp, iMessage) as the referrer's card.
  const title = `${friendHeadline(referrer.firstName, offer.friend)} | ${BRAND_NAME}`;
  const share = {
    title,
    description: "Build your tiffin plan. Your gift lands in your wallet after your first paid order.",
    image: { url: referCardPath(code, { size: "og" }), width: 1200, height: 630, alt: `${BRAND_NAME} referral code ${code}` },
  };
  const sticker = (await loadLandingPromos("tiffingrab"))?.sticker;
  const promo = sticker?.code && sticker.savings ? { code: sticker.code, savings: sticker.savings } : null;
  return { kind: "friend" as const, code, firstName: referrer.firstName, friend: offer.friend, promo, text: { ...text, title }, share };
}

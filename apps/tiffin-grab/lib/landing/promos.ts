import { BRAND_HOST, type Brand } from "@/lib/brand";
import { getAppSettings } from "@/lib/settings";
import { formatDiscount } from "@/lib/format/currency";
import { formatMoney } from "@foundry/commons/util/money";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { promoSavings } from "@/lib/landing/savings";
import { couponsService, type AvailableCoupon } from "@/lib/coupons/coupons.service";
import { hasPlacement } from "@/lib/promotions/live";
import { promotionsService, type Promotion } from "@/lib/promotions/promotions.service";
import { publicApiCache } from "@/lib/landing/revalidate-site";

import type { LandingPromo, LandingPromos } from "@/lib/landing/promo-types";

export type { LandingPromo, LandingPromos, PromoPlacement } from "@/lib/landing/promo-types";

// `c` is the estimate-link coupon key (lib/wizard/selections.ts QUOTE_PARAMS): it rides
// through sign-in to checkout, which re-validates it server side.
export const subscribeHref = (code: string | null) => (code ? `/subscribe?c=${encodeURIComponent(code)}` : "/subscribe");

export function couponHeadline(c: Pick<AvailableCoupon, "valuePct" | "valueAmount" | "name">, currency: string): string {
  const pct = c.valuePct != null ? Number(c.valuePct) : 0;
  const amt = c.valueAmount != null ? Number(c.valueAmount) : 0;
  if (pct > 0) return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}% off`;
  if (amt > 0) return formatDiscount({ valueAmount: amt }, currency);
  return c.name;
}

function fromCoupon(c: AvailableCoupon, snapshot: CatalogSnapshot | null, currency: string): LandingPromo {
  const savings = snapshot ? promoSavings(snapshot, c, currency) : null;
  return {
    savings,
    id: `coupon:${c.code}`,
    title: `${couponHeadline(c, currency)} with ${c.code}`,
    blurb: c.description ?? c.name,
    html: null,
    imageUrl: null,
    code: c.code,
    badge: savings?.headline ?? couponHeadline(c, currency),
    href: subscribeHref(c.code),
    cta: "Claim offer",
  };
}

// Biggest saving first, so the sticker and popup lead with the strongest offer.
const strength = (c: AvailableCoupon) => (Number(c.valuePct ?? 0) * 1000) + Number(c.valueAmount ?? 0);

// Staff paste our own photos as absolute URLs (https://tiffingrab.ca/landing/...). Keep only the
// path so the tile can go through next/image (WebP at its width) instead of the full JPEG.
export function ownImagePath(url: string | null): string | null {
  if (!url) return url;
  try {
    const u = new URL(url);
    const own = u.hostname === BRAND_HOST || u.hostname.endsWith(`.${BRAND_HOST}`);
    return own && !u.search && u.pathname.startsWith("/landing/") ? u.pathname : url;
  } catch {
    return url;
  }
}

// The last full day, so an end of Dec 2 00:00 reads "Ends Tue, Dec 1".
export function endsLabel(endsAt: number | null, timezone: string): string | null {
  if (endsAt == null) return null;
  return `Ends ${new Intl.DateTimeFormat("en-CA", { timeZone: timezone, weekday: "short", month: "short", day: "numeric" }).format(endsAt - 1)}`;
}

/** Plan discounts only, as a share of the subtotal ("25%"): a fixed code is money, not a percent. */
export function planPercentOff(r: { subtotal: number; lines: { label: string; amount: number }[] }): string | null {
  if (r.subtotal <= 0) return null;
  const off = r.lines.filter((l) => !l.label.startsWith("Code ")).reduce((s, l) => s + l.amount, 0);
  // The epsilon keeps an exact 25% from flooring to 24 on float noise.
  const pct = Math.floor((off / r.subtotal) * 100 + 1e-9);
  return pct > 0 ? `${pct}%` : null;
}

// shortcut: seasonal look keyed off the title, until promotions get a staff-picked theme column.
const SALE_TITLE = /black friday|cyber monday|boxing day/i;

function fromPromotion(p: Promotion, coupons: Map<string, AvailableCoupon>, snapshot: CatalogSnapshot | null, currency: string, timezone: string): LandingPromo {
  const coupon = p.couponCode ? coupons.get(p.couponCode.toUpperCase()) : undefined;
  const savings = coupon && snapshot ? promoSavings(snapshot, coupon, currency) : null;
  return {
    savings,
    id: p.publicId,
    title: p.title,
    blurb: p.blurb,
    html: p.html,
    imageUrl: ownImagePath(p.imageUrl),
    // A worked-out saving beats a typed one: a hand-typed "$65 off" drifted from what checkout gives.
    badge: savings?.headline ?? (p.badge || (coupon ? couponHeadline(coupon, currency) : null)),
    code: p.couponCode,
    href: p.ctaHref || subscribeHref(p.couponCode),
    cta: p.ctaLabel,
    endsLabel: endsLabel(p.endsAt, timezone),
    endsAt: p.endsAt,
    sale: SALE_TITLE.test(p.title),
    upTo: savings?.best ? formatMoney(Math.floor(savings.best.total), currency, { whole: true }) : null,
    upToPct: savings?.best ? planPercentOff(savings.best) : null,
    minSpend: coupon?.minSubtotal && Number(coupon.minSubtotal) > 0 ? formatMoney(Number(coupon.minSubtotal), currency, { whole: true }) : null,
  };
}

const PROMOS_NONE: LandingPromos = { sticker: null, popup: null, sections: [], bar: null };

/**
 * Optional content: any failure reads as "no promos". Every public page's shell (404s and bot
 * probes included) renders this, so it reads through publicApiCache: promotion and coupon writes,
 * their start/end times (site boundary wake) and a coupon's last use all evict it.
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
  const [coupons, live, snapshot, { currency, timezone }] = await Promise.all([
    couponsService.listAvailable().catch(() => [] as AvailableCoupon[]),
    promotionsService.listLive(site).catch(() => [] as Promotion[]),
    loadCatalogSnapshot().catch(() => null),
    getAppSettings(),
  ]);
  const byCode = new Map(coupons.map((c) => [c.code.toUpperCase(), c]));
  const placed = (placement: string) => live.filter((x) => hasPlacement(x, placement)).map((p) => fromPromotion(p, byCode, snapshot, currency, timezone));
  // Coupons are not per site: only the main site falls back to its best coupon as the sticker.
  const strongest = site === "tiffingrab" ? coupons.toSorted((a, b) => strength(b) - strength(a))[0] : undefined;
  return {
    sticker: placed("sticker")[0] ?? (strongest ? fromCoupon(strongest, snapshot, currency) : null),
    popup: placed("popup")[0] ?? null,
    sections: placed("section"),
    bar: placed("bar")[0] ?? null,
  };
}

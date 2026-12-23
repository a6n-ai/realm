import { hasPlacement } from "./live";
import type { PromotionRow } from "./service";

/** What leaves the server for the public site: no priorities, dates or staff fields. */
export interface PublicPromo {
  id: string;
  title: string;
  blurb: string | null;
  /** Short headline ("15% off"); falls back to the title. */
  badge: string;
  imageUrl: string | null;
  code: string | null;
  href: string;
  cta: string;
  /** "Ends Sat, 20 Dec"; null when it runs until switched off. */
  endsLabel: string | null;
}

export interface PublicPromos {
  /** Round sticker on the home hero: highest-priority "sticker" promotion. */
  sticker: PublicPromo | null;
  /** Opens once per visitor: highest-priority "popup" promotion. */
  popup: PublicPromo | null;
  /** Offer cards on the home page: every live "section" promotion, priority order. */
  sections: PublicPromo[];
  /** Strip above the header on every public page: highest-priority "bar" promotion. */
  bar: PublicPromo | null;
}

export const PROMOS_NONE: PublicPromos = { sticker: null, popup: null, sections: [], bar: null };

const endsLabel = (iso: string | null) =>
  iso ? `Ends ${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))}` : null;

const toPublic = (p: PromotionRow): PublicPromo => ({
  id: p.id,
  title: p.title,
  blurb: p.blurb,
  badge: p.badge || p.title,
  imageUrl: p.imageUrl,
  code: p.code,
  href: p.ctaHref || "/plan",
  cta: p.ctaLabel,
  endsLabel: endsLabel(p.endsOn),
});

/** `live` is already in priority order. */
export function toPublicPromos(live: PromotionRow[]): PublicPromos {
  const placed = (where: Parameters<typeof hasPlacement>[1]) => live.filter((p) => hasPlacement(p, where)).map(toPublic);
  return { sticker: placed("sticker")[0] ?? null, popup: placed("popup")[0] ?? null, sections: placed("section"), bar: placed("bar")[0] ?? null };
}

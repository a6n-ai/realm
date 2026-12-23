import { friendOfferParts, referralPillLabel, referrerOfferParts, siteFigure, type CoinRate } from "@/lib/referrals/share";
import type { ReferralSettings } from "@/lib/referrals/referral-settings.pure";

export type OfferFigure = { big: string; small: string };

export type ReferralOffer = {
  /** Either side pays something; false hides every referral surface. */
  on: boolean;
  friend: OfferFigure | null;
  referrer: OfferFigure | null;
  maxPerReferrer: number | null;
  pillLabel: string | null;
  /** Coins the friend gets on a flat reward (the demo counts them up); null in pct mode or when off. */
  friendCoins: number | null;
  referrerCoins: number | null;
};

const forSite = (f: OfferFigure | null): OfferFigure | null => (f ? { ...f, big: siteFigure(f.big) } : null);

export const OFFER_OFF: ReferralOffer = { on: false, friend: null, referrer: null, maxPerReferrer: null, pillLabel: null, friendCoins: null, referrerCoins: null };

/** The public figures for the settings and the coin value in force (null rate = coins only). */
export function offerFrom(settings: ReferralSettings, rate: CoinRate): ReferralOffer {
  const friend = friendOfferParts(settings, rate);
  const referrer = referrerOfferParts(settings, rate);
  return {
    on: friend != null || referrer != null,
    friend: forSite(friend),
    referrer: forSite(referrer),
    maxPerReferrer: settings.maxPerReferrer,
    pillLabel: referralPillLabel(friend),
    friendCoins: settings.mode === "flat" && settings.friendValue > 0 ? settings.friendValue : null,
    referrerCoins: settings.mode === "flat" && settings.referrerValue > 0 ? settings.referrerValue : null,
  };
}

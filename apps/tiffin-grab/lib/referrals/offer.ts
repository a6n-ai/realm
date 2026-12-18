import type { CoinRate } from "@/lib/referrals/share";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getReferralSettings } from "@/lib/referrals/referral-settings";
import { walletService } from "@/lib/wallet/wallet.service";
import { OFFER_OFF, offerFrom, type ReferralOffer } from "./offer.pure";

export type { OfferFigure, ReferralOffer } from "./offer.pure";

/** The active coin rate for display; null when none is set for the currency (callers then show coins only). */
export async function activeCoinRate(currency: string): Promise<CoinRate> {
  const perCoin = await walletService.activeRate(currency).catch(() => null);
  return perCoin == null ? null : { perCoin, currency };
}

/** Optional content: any failure reads as "no referral offer" (every caller hides the surface when `on` is false). */
export async function loadReferralOffer(): Promise<ReferralOffer> {
  try {
    return await buildReferralOffer();
  } catch {
    return OFFER_OFF;
  }
}

/** Throws on failure: for callers that must not cache a fallback (the public API keeps answers for an hour). */
export async function buildReferralOffer(): Promise<ReferralOffer> {
  const [settings, { currency }] = await Promise.all([getReferralSettings(), getAppSettings()]);
  return offerFrom(settings, await activeCoinRate(currency));
}

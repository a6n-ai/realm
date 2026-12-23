import type { Db } from "@/db/d1/client";
import type { CoinRate } from "@/lib/referrals/share";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getReferralSettingsD1 } from "@/lib/settings/config.d1";
import { activeRate } from "@/lib/wallet/wallet.d1";
import { OFFER_OFF, offerFrom, type ReferralOffer } from "./offer.pure";

export type { ReferralOffer };

export async function activeCoinRateD1(db: Db, currency: string): Promise<CoinRate> {
  const perCoin = await activeRate(db, currency).catch(() => null);
  return perCoin == null ? null : { perCoin, currency };
}

/** Throws on failure: for callers that must not cache a fallback. */
export async function buildReferralOfferD1(db: Db): Promise<ReferralOffer> {
  const [settings, { currency }] = await Promise.all([getReferralSettingsD1(db), getAppSettingsD1(db)]);
  return offerFrom(settings, await activeCoinRateD1(db, currency));
}

/** Any failure reads as "no referral offer"; every caller hides the surface when `on` is false. */
export async function loadReferralOfferD1(db: Db): Promise<ReferralOffer> {
  try {
    return await buildReferralOfferD1(db);
  } catch {
    return OFFER_OFF;
  }
}

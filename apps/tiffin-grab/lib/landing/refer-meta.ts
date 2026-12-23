import { BRAND_NAME } from "@/lib/brand";
import type { PageText } from "@/lib/landing/meta";
import { referHeadline } from "@/lib/referrals/headline";
import type { ReferralOffer } from "@/lib/referrals/offer.d1";

export function referPageText(offer: ReferralOffer): PageText {
  const description = offer.on ? `${referHeadline(offer)} Share your ${BRAND_NAME} link; when a friend pays for their first plan, you both get coins.` : "TiffinGrab referrals are paused right now.";
  const title = offer.on ? `Refer a Friend: ${referHeadline(offer).replace(/\.$/, "")} | ${BRAND_NAME}` : `Refer a Friend | ${BRAND_NAME}`;
  return { title, description, path: "/refer" };
}

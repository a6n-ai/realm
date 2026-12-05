import type { ComponentProps } from "react";
import type { Wizard } from "@/components/wizard/wizard";
import { siteForPlanType } from "@/lib/brand";
import { couponsService } from "@/lib/coupons/coupons.service";
import { deliveryIsFree } from "@/lib/landing/live-figures";
import { summaryOrNull } from "@/lib/landing/reviews";
import { parseMode } from "@/lib/mode/cookie";
import { parseReferralCode } from "@/lib/referrals/cookie";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { findReferrerByCode } from "@/lib/referrals/referrals.service";
import { referCardPath } from "@/lib/referrals/share";
import { healthOrigin } from "@/lib/routing/apex";
import { googleClientId } from "@/lib/runtime/env";
import { loadBuilderInputs, withFirstStart } from "@/lib/wizard/builder-inputs";
import { initialSelections, quoteCodes, quoteCoins, selectionsFromQuote, type QuoteParams } from "@/lib/wizard/selections";
import { googleSignInEnabled } from "@foundry/auth";

export type SubscribeParams = QuoteParams & { error?: string; ref?: string; mode?: string };
export type SubscribeRequest = { orgId: string | null; modeCookie: string | undefined; refCookie: string | undefined };

/**
 * The signed-out builder. The caller has already sent a signed-in visitor on: they order from /me/renew,
 * with their own prefill and current-plan hints. The email is asked at "Continue to checkout".
 */
export async function subscribePageData(params: SubscribeParams, request: SubscribeRequest) {
  // The cookie wins here, but a ?mode= on this very request may not be written yet.
  const mode = parseMode(params.mode) ?? parseMode(request.modeCookie);
  const [coupons, inputs, reviews] = await Promise.all([couponsService.listAvailable(), loadBuilderInputs(request.orgId), summaryOrNull(siteForPlanType(mode))]);
  const { catalog, client, today, holidayDates, popular, trial } = inputs;
  // A mode with nothing to sell (Health before its plans have priced sizes) must say so, not quietly
  // fall back to every plan: the wizard's filter shows the whole catalog when the mode matches none.
  if (mode) {
    const modePlans = new Set(client.plans.filter((p) => p.planType === mode).map((p) => p.key));
    if (!client.mealSizes.some((m) => modePlans.has(m.planKey))) return { kind: "closed" as const, menuHref: `${healthOrigin()}/menu` };
  }
  const trust = { rating: reviews?.rating ?? 0, reviews: reviews?.total ?? 0, freeDelivery: deliveryIsFree(catalog) };
  const quoted = selectionsFromQuote(client, params);
  const initial = withFirstStart(client, quoted ?? initialSelections, today, null, holidayDates);
  // ?ref= first: on a share link's first hit the cookie is set on the response, so the request does not carry it yet.
  const referralCode = parseReferralCode(params.ref) ?? (request.refCookie ?? "");
  // A share link's gift, said here so it never looks lost between the friend page and payment.
  const [referrer, offer] = referralCode ? await Promise.all([findReferrerByCode(referralCode), loadReferralOffer()]) : [null, null];
  const gift = referrer && offer?.friend ? { from: referrer.firstName, figure: offer.friend.big } : null;
  // Checked with `satisfies`, not a return type: Wizard also takes JSX props, which never come from here.
  const wizard = {
    catalog: client,
    initialPlanType: mode ?? undefined,
    closeHref: "/",
    exitHref: "/",
    origin: "subscribe" as const,
    initial,
    quote: quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null,
    promoCodes: quoted ? [] : quoteCodes(params),
    holidayDates,
    popular,
    trial,
    trust,
    signIn: { googleClientId: googleSignInEnabled() ? googleClientId() : null, oauthError: params.error ?? null, referralCode },
  } satisfies ComponentProps<typeof Wizard>;
  return { kind: "builder" as const, wizard, gift, coupons };
}

/** A referral link previews (WhatsApp, iMessage, Facebook) as the friend's card with their code; null without a code someone holds. */
export async function referralShare(raw: string | undefined) {
  const ref = parseReferralCode(raw);
  if (!ref) return null;
  const referrer = await findReferrerByCode(ref);
  if (!referrer) return null;
  return {
    title: `${referrer.firstName ?? "A friend"} invited you to TiffinGrab`,
    description: `Use code ${ref} on your first tiffin plan.`,
    image: { url: referCardPath(ref, { size: "og" }), width: 1200, height: 630, alt: `TiffinGrab referral code ${ref}` },
  };
}

import type { ComponentProps } from "react";
import type { HealthForm } from "@/components/health-form/health-form";
import type { Wizard } from "@/components/wizard/wizard";
import { siteForPlanType, type Brand } from "@/lib/brand";
import { dietPlans, type CatalogSnapshot, type ClientCatalogSnapshot } from "@/lib/catalog/types";
import type { AvailableCoupon } from "@/lib/coupons/coupons.service.d1";
import type { HealthFormInputs } from "@/lib/health-form/inputs-core";
import { formKind } from "@/lib/health-form/meal-form";
import { modeOptions, quoteModeQuery, subscribeMeta, wizardPlanType } from "@/lib/health-form/page-meta";
import { deliveryIsFree } from "@/lib/landing/live-figures";
import type { PageText } from "@/lib/landing/meta";
import { parseMode } from "@/lib/mode/cookie";
import { parseReferralCode } from "@/lib/referrals/cookie";
import type { ReferralOffer } from "@/lib/referrals/offer.pure";
import { referCardPath } from "@/lib/referrals/share";
import { healthOrigin } from "@/lib/routing/apex";
import { googleClientId } from "@/lib/runtime/env";
import { withFirstStart } from "@/lib/wizard/builder-inputs.pure";
import { SUBSCRIBE_PAGE } from "@/lib/wizard/subscribe-meta";
import { initialSelections, quoteCodes, quoteCoins, selectionsFromQuote, type QuoteParams } from "@/lib/wizard/selections";
import { googleSignInEnabled } from "@foundry/auth";
import type { PlanType } from "@/db/schema/enums";

export type SubscribeDeps = {
  loadCatalogSnapshot: (orgId: string | null) => Promise<CatalogSnapshot>;
  listAvailableCoupons: () => Promise<AvailableCoupon[]>;
  loadBuilderInputs: (orgId: string | null) => Promise<{ catalog: CatalogSnapshot; client: ClientCatalogSnapshot; today: Date; holidayDates: string[]; holidayNames: Record<string, string>; popular: any; trial: any }>;
  summaryOrNull: (site: Brand) => Promise<{ rating: number; total: number } | null>;
  openModes: (orgId: string | null) => Promise<PlanType[]>;
  loadHealthFormInputs: (orgId: string | null, mode: PlanType) => Promise<HealthFormInputs | null>;
  loadSectionInputs: (orgId: string | null) => Promise<HealthFormInputs[]>;
  findReferrerByCode: (code: string) => Promise<{ firstName: string | null } | null>;
  loadReferralOffer: () => Promise<ReferralOffer>;
};

export type SubscribeParams = QuoteParams & { error?: string; ref?: string; mode?: string; style?: string };
export type SubscribeRequest = { orgId: string | null; modeCookie: string | undefined; refCookie: string | undefined };

/** A quote link into another mode than the cookie's goes to the same link naming that mode, so the mode cookie gets written. */
async function quoteModeHref(d: SubscribeDeps, params: SubscribeParams, orgId: string | null, modeCookie: string | undefined) {
  if (!params.p) return null;
  const query = quoteModeQuery(await d.loadCatalogSnapshot(orgId), params, parseMode(modeCookie));
  return query ? `/subscribe${query}` : null;
}

/**
 * The signed-out builder. The caller has already sent a signed-in visitor on: they order from /me/renew,
 * with their own prefill and current-plan hints. The email is asked at "Continue to checkout".
 */
async function subscribePageData(d: SubscribeDeps, params: SubscribeParams, request: SubscribeRequest) {
  // The cookie wins here, but a ?mode= on this very request may not be written yet.
  const mode = parseMode(params.mode) ?? parseMode(request.modeCookie);
  const [coupons, inputs, reviews, open] = await Promise.all([d.listAvailableCoupons(), d.loadBuilderInputs(request.orgId), d.summaryOrNull(siteForPlanType(mode)), d.openModes(request.orgId)]);
  const { catalog, client, today, holidayDates, holidayNames, popular, trial } = inputs;
  // A mode with nothing to sell (Health before its plans have priced sizes) must say so: the wizard
  // only checks that the mode has a plan, not that the plan has a priced size.
  if (mode) {
    const modePlans = new Set(dietPlans(client.plans).filter((p) => p.planType === mode).map((p) => p.key));
    if (!client.mealSizes.some((m) => modePlans.has(m.planKey))) return { kind: "closed" as const, menuHref: `${healthOrigin()}/menu` };
  }
  // ?ref= first: on a share link's first hit the cookie is set on the response, so the request does not carry it yet.
  const referralCode = parseReferralCode(params.ref) ?? (request.refCookie ?? "");
  const signIn = { googleClientId: googleSignInEnabled() ? googleClientId() : null, oauthError: params.error ?? null, referralCode };
  // A share link's gift, said here so it never looks lost between the friend page and payment.
  const [referrer, offer] = referralCode ? await Promise.all([d.findReferrerByCode(referralCode), d.loadReferralOffer()]) : [null, null];
  const gift = referrer && offer?.friend ? { from: referrer.firstName, figure: offer.friend.big } : null;
  if (mode && formKind(mode) === "health") {
    const health = await d.loadHealthFormInputs(request.orgId, mode);
    if (health) {
      const quote = selectionsFromQuote(health.client, params);
      const initial = withFirstStart(health.client, quote ?? initialSelections, health.today, null, health.holidayDates);
      const form = {
        catalog: health.client,
        rules: health.rules,
        weeks: health.weeks,
        trial: health.trial,
        initial,
        today: health.today,
        holidayDates: health.holidayDates,
        origin: "subscribe" as const,
        // Absolute: /subscribe can be served on the TiffinGrab host, where "/" is TiffinGrab.
        closeHref: `${healthOrigin()}/`,
        quote: quote ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null,
        promoCodes: quote ? [] : quoteCodes(params),
        signIn,
        modes: modeOptions(open),
      } satisfies ComponentProps<typeof HealthForm>;
      return { kind: "health" as const, form, gift, coupons: coupons.filter((c) => !c.planTypes.length || c.planTypes.includes(health.category)) };
    }
  }
  const trust = { rating: reviews?.rating ?? 0, reviews: reviews?.total ?? 0, freeDelivery: deliveryIsFree(catalog) };
  const quoted = selectionsFromQuote(client, params);
  const initial = withFirstStart(client, quoted ?? initialSelections, today, null, holidayDates);
  // Checked with `satisfies`, not a return type: Wizard also takes JSX props, which never come from here.
  const wizard = {
    catalog: client,
    initialPlanType: wizardPlanType(mode),
    closeHref: "/",
    exitHref: "/",
    origin: "subscribe" as const,
    initial,
    initialStyle: params.style ?? null,
    // A size page's Subscribe link (?p=&m=) has no schedule or length: not an estimate the price can "differ" from.
    quote: quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params), partial: !params.f && !params.w } : null,
    promoCodes: quoted ? [] : quoteCodes(params),
    holidayDates,
    holidayNames,
    popular,
    trial,
    trust,
    signIn,
    modes: modeOptions(open),
  } satisfies ComponentProps<typeof Wizard>;
  return { kind: "builder" as const, wizard, sections: await d.loadSectionInputs(request.orgId), gift, coupons };
}

/** The title and description follow the mode: the cookie wins, but a ?mode= on this very request is not written yet. */
export function subscribeText(params: { mode?: string }, modeCookie: string | undefined): PageText {
  return { ...SUBSCRIBE_PAGE, ...subscribeMeta(parseMode(params.mode) ?? parseMode(modeCookie)) };
}

/** A referral link previews (WhatsApp, iMessage, Facebook) as the friend's card with their code; null without a code someone holds. */
async function referralShare(d: SubscribeDeps, raw: string | undefined) {
  const ref = parseReferralCode(raw);
  if (!ref) return null;
  const referrer = await d.findReferrerByCode(ref);
  if (!referrer) return null;
  return {
    title: `${referrer.firstName ?? "A friend"} invited you to TiffinGrab`,
    description: `Use code ${ref} on your first tiffin plan.`,
    image: { url: referCardPath(ref, { size: "og" }), width: 1200, height: 630, alt: `TiffinGrab referral code ${ref}` },
  };
}

/** Both entry points over whichever store `deps` read. */
export const subscribeWith = (d: SubscribeDeps) => ({
  quoteModeHref: (params: SubscribeParams, orgId: string | null, modeCookie: string | undefined) => quoteModeHref(d, params, orgId, modeCookie),
  subscribePageData: (params: SubscribeParams, request: SubscribeRequest) => subscribePageData(d, params, request),
  referralShare: (raw: string | undefined) => referralShare(d, raw),
});

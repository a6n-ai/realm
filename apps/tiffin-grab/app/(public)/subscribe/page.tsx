import type { Viewport } from "next";
import Link from "next/link";
import { Button } from "@foundry/ui/button";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { MODE_COOKIE, parseMode } from "@/lib/mode/cookie";
import { REFERRAL_COOKIE, parseReferralCode } from "@/lib/referrals/cookie";
import { Wizard } from "@/components/wizard/wizard";
import { customerFunnelUserId } from "@/lib/account/funnel-entry";
import { googleClientId } from "@/lib/runtime/env";
import { googleSignInEnabled } from "@foundry/auth";
import { couponsService, type AvailableCoupon } from "@/lib/coupons/coupons.service";
import { SubscribeCouponsPreview } from "@/components/wizard/subscribe-coupons-preview";
import { initialSelections, newOrderHref, quoteCodes, quoteCoins, selectionsFromQuote, type QuoteParams } from "@/lib/wizard/selections";
import { loadBuilderInputs, withFirstStart } from "@/lib/wizard/builder-inputs";
import { summaryOrNull } from "@/lib/landing/reviews";
import { siteForPlanType } from "@/lib/brand";
import { deliveryIsFree } from "@/lib/landing/live-figures";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/landing/meta";
import { referCardPath } from "@/lib/referrals/share";
import { findReferrerByCode } from "@/lib/referrals/referrals.service";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { ReferralGift } from "@/components/wizard/referral-gift";
import { ModeNotOpen } from "@/components/wizard/mode-not-open";
import { healthOrigin } from "@/lib/routing/apex";
import { HealthForm } from "@/components/health-form/health-form";
import { formKind } from "@/lib/health-form/meal-form";
import { loadHealthFormInputs } from "@/lib/health-form/inputs";
import { modeOptions, quoteModeQuery, subscribeMeta, wizardPlanType } from "@/lib/health-form/page-meta";
import { openModes } from "@/lib/mode/open-modes";
import { loadCatalogSnapshot } from "@/lib/catalog/load";

// A referral link previews (WhatsApp, iMessage, Facebook) as the friend's promo card with their code.
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ ref?: string; mode?: string }> }): Promise<Metadata> {
  const params = await searchParams;
  const mode = parseMode(params.mode) ?? parseMode((await cookies()).get(MODE_COOKIE)?.value);
  const { title: pageTitle, description: pageDescription } = subscribeMeta(mode);
  const meta = pageMeta(pageTitle, pageDescription, "/subscribe");
  const ref = parseReferralCode(params.ref);
  if (!ref) return meta;
  const image = { url: referCardPath(ref, { size: "og" }), width: 1200, height: 630, alt: `TiffinGrab referral code ${ref}` };
  const referrer = await findReferrerByCode(ref);
  if (!referrer) return meta;
  const title = `${referrer.firstName ?? "A friend"} invited you to TiffinGrab`;
  const description = `Use code ${ref} on your first tiffin plan.`;
  return {
    ...meta,
    openGraph: { ...meta.openGraph, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

export const dynamic = "force-dynamic";

function offers(gift: { from: string | null; figure: string } | null, coupons: AvailableCoupon[]) {
  if (!gift && !coupons.length) return undefined;
  return <>{gift ? <ReferralGift from={gift.from} figure={gift.figure} /> : null}<SubscribeCouponsPreview coupons={coupons} /></>;
}

// Paint under the notch (the sticky header and bottom bar pad back with env()). The browser
// bars follow the in-app theme through <BrowserChrome> in the root layout.
export const viewport: Viewport = {
  viewportFit: "cover",
};

export default async function SubscribePage({ searchParams }: { searchParams: Promise<{ error?: string; ref?: string; mode?: string } & QuoteParams> }) {
  const params = await searchParams;
  // Signed out: build and price the plan first; the wizard asks for the email only at "Continue to
  // checkout", then opens /checkout signed in (every order still has an owner who can pay and upload proof).
  // Signed in: the same wizard on /me/renew, with the customer's own prefill and current-plan hints.
  const userId = await customerFunnelUserId();
  const jar = await cookies();
  const quoteQuery = params.p ? quoteModeQuery(await loadCatalogSnapshot(await resolveRequestOrg()), params, parseMode(jar.get(MODE_COOKIE)?.value)) : null;
  if (quoteQuery) redirect(`/subscribe${quoteQuery}`);
  // A staff estimate link carries the quoted plan; it rides along to the stepper.
  if (userId != null) redirect(newOrderHref(params));

  // The cookie wins here, but a ?mode= on this very request has not been written yet (the proxy sets it on this response).
  const mode = parseMode(params.mode) ?? parseMode(jar.get(MODE_COOKIE)?.value);
  const [coupons, inputs, reviews, open] = await Promise.all([couponsService.listAvailable(), resolveRequestOrg().then(loadBuilderInputs), summaryOrNull(siteForPlanType(mode)), resolveRequestOrg().then(openModes)]);
  const { catalog, client, today, holidayDates, popular, trial } = inputs;
  // A mode with nothing to sell (Health before its plans have priced sizes) must say so: the wizard
  // only checks that the mode has a plan, not that the plan has a priced size.
  if (mode) {
    const modePlans = new Set(client.plans.filter((p) => p.planType === mode).map((p) => p.key));
    if (!client.mealSizes.some((m) => modePlans.has(m.planKey))) {
      return (
        <main id="main">
          <ModeNotOpen title="Health plans open soon" text="We are finishing the Health menu and prices. Browse the dishes now, or start an Indian tiffin plan today.">
            <Button render={<Link href={`${healthOrigin()}/menu`} />}>See the Health menu</Button>
            <Button variant="outline" render={<Link href="/subscribe?mode=tiffin" />}>Indian tiffins</Button>
          </ModeNotOpen>
        </main>
      );
    }
  }
  // ?ref= first: on a share link's first hit the proxy sets the cookie on this
  // response, so the request itself doesn't carry it yet.
  const referralCode = parseReferralCode(params.ref) ?? (jar.get(REFERRAL_COOKIE)?.value ?? "");
  // A share link's gift, said here so it never looks lost between the friend page and payment.
  const [referrer, offer] = referralCode ? await Promise.all([findReferrerByCode(referralCode), loadReferralOffer()]) : [null, null];
  const gift = referrer && offer?.friend ? { from: referrer.firstName, figure: offer.friend.big } : null;
  if (mode && formKind(mode) === "health") {
    const org = await resolveRequestOrg();
    const health = await loadHealthFormInputs(org, mode);
    if (health) {
      const healthQuote = selectionsFromQuote(health.client, params);
      const healthInitial = withFirstStart(health.client, healthQuote ?? initialSelections, health.today, null, health.holidayDates);
      return (
        <>
        <a href="#main" className="sr-only z-50 rounded-full bg-foreground px-4 py-3 text-sm font-semibold text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
        <main id="main" tabIndex={-1} className="customer-app mx-auto w-full max-w-5xl px-4 outline-none">
          <HealthForm
            catalog={health.client}
            rules={health.rules}
            weeks={health.weeks}
            trial={health.trial}
            initial={healthInitial}
            today={health.today}
            holidayDates={health.holidayDates}
            origin="subscribe"
            closeHref="/"
            quote={healthQuote ? { picks: healthInitial, codes: quoteCodes(params), coins: quoteCoins(params) } : null}
            promoCodes={healthQuote ? [] : quoteCodes(params)}
            signIn={{ googleClientId: googleSignInEnabled() ? googleClientId() : null, oauthError: params.error ?? null, referralCode }}
            freeDelivery={health.freeDelivery}
            modes={modeOptions(open)}
            intro={offers(gift, coupons.filter((c) => !c.planTypes.length || c.planTypes.includes(health.category)))}
          />
        </main>
        </>
      );
    }
  }
  const trust = { rating: reviews?.rating ?? 0, reviews: reviews?.total ?? 0, freeDelivery: deliveryIsFree(catalog) };
  const quoted = selectionsFromQuote(client, params);
  const initial = withFirstStart(client, quoted ?? initialSelections, today, null, holidayDates);
  const { error } = params;

  return (
    <>
    <a href="#main" className="sr-only z-50 rounded-full bg-foreground px-4 py-3 text-sm font-semibold text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
    <main id="main" tabIndex={-1} className="customer-app mx-auto w-full max-w-3xl px-4 outline-none">
      <Wizard
        catalog={client}
        initialPlanType={wizardPlanType(mode)}
        closeHref="/"
        exitHref="/"
        origin="subscribe"
        initial={initial}
        quote={quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null}
        promoCodes={quoted ? [] : quoteCodes(params)}
        holidayDates={holidayDates}
        popular={popular}
        trial={trial}
        trust={trust}
        modes={modeOptions(open)}
        intro={offers(gift, coupons)}
        signIn={{ googleClientId: googleSignInEnabled() ? googleClientId() : null, oauthError: error ?? null, referralCode }}
      />
    </main>
    </>
  );
}

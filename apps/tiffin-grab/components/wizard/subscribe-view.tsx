import Link from "@/lib/web/link";
import { Button } from "@foundry/ui/button";
import { HealthForm } from "@/components/health-form/health-form";
import { ModeNotOpen } from "@/components/wizard/mode-not-open";
import { ReferralGift } from "@/components/wizard/referral-gift";
import { SubscribeCouponsPreview } from "@/components/wizard/subscribe-coupons-preview";
import { PlanBuilder } from "@/components/wizard/plan-builder";
import type { subscribeD1 } from "@/lib/wizard/subscribe.page-data.d1";

export function SubscribeView({ data }: { data: Awaited<ReturnType<ReturnType<typeof subscribeD1>["subscribePageData"]>> }) {
  if (data.kind === "closed") {
    return (
      <main id="main">
        <ModeNotOpen title="Health plans open soon" text="We are finishing the Health menu and prices. Browse the dishes now, or start an Indian tiffin plan today.">
          <Button render={<Link href={data.menuHref} />}>See the Health menu</Button>
          <Button variant="outline" render={<Link href="/subscribe?mode=tiffin" />}>Indian tiffins</Button>
        </ModeNotOpen>
      </main>
    );
  }
  const skip = <a href="#main" className="sr-only z-50 rounded-full bg-foreground px-4 py-3 text-sm font-semibold text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>;
  const intro = data.gift || data.coupons.length ? <>{data.gift ? <ReferralGift from={data.gift.from} figure={data.gift.figure} /> : null}<SubscribeCouponsPreview coupons={data.coupons} /></> : undefined;
  if (data.kind === "health") {
    return (
      <>
        {skip}
        <main id="main" tabIndex={-1} className="customer-app mx-auto w-full max-w-5xl px-4 outline-none">
          <HealthForm {...data.form} intro={intro} />
        </main>
      </>
    );
  }
  return (
    <>
      {skip}
      <main id="main" tabIndex={-1} className="customer-app mx-auto w-full max-w-3xl px-4 outline-none">
        {/* The wizard's steps are h3s; the page still needs one h1 for crawlers and screen readers. */}
        <h1 className="sr-only">Build your tiffin plan</h1>
        <PlanBuilder {...data.wizard} sections={data.sections} intro={intro} />
      </main>
    </>
  );
}

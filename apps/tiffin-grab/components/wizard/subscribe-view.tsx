import { ModeNotOpen } from "@/components/wizard/mode-not-open";
import { ReferralGift } from "@/components/wizard/referral-gift";
import { SubscribeCouponsPreview } from "@/components/wizard/subscribe-coupons-preview";
import { Wizard } from "@/components/wizard/wizard";
import type { subscribePageData } from "@/lib/wizard/subscribe.page-data";

export function SubscribeView({ data }: { data: Awaited<ReturnType<typeof subscribePageData>> }) {
  if (data.kind === "closed") return <ModeNotOpen menuHref={data.menuHref} />;
  const { wizard, gift, coupons } = data;
  return (
    <>
      <a href="#main" className="sr-only z-50 rounded-full bg-foreground px-4 py-3 text-sm font-semibold text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <main id="main" tabIndex={-1} className="customer-app mx-auto w-full max-w-3xl px-4 outline-none">
        <Wizard
          {...wizard}
          intro={gift || coupons.length ? <>{gift ? <ReferralGift from={gift.from} figure={gift.figure} /> : null}<SubscribeCouponsPreview coupons={coupons} /></> : undefined}
        />
      </main>
    </>
  );
}

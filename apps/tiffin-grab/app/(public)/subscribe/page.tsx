import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SubscribeView } from "@/components/wizard/subscribe-view";
import { customerFunnelUserId } from "@/lib/account/funnel-entry";
import { pageMeta } from "@/lib/landing/meta";
import { MODE_COOKIE } from "@/lib/mode/cookie";
import { REFERRAL_COOKIE } from "@/lib/referrals/cookie";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { quoteModeHref, referralShare, subscribePageData, subscribeText, type SubscribeParams } from "@/lib/wizard/subscribe.page-data";
import { newOrderHref } from "@/lib/wizard/selections";

// A referral link previews (WhatsApp, iMessage, Facebook) as the friend's promo card with their code.
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ ref?: string; mode?: string }> }): Promise<Metadata> {
  const params = await searchParams;
  const { title: pageTitle, description: pageDescription, path } = subscribeText(params, (await cookies()).get(MODE_COOKIE)?.value);
  const meta = pageMeta(pageTitle, pageDescription, path);
  const share = await referralShare(params.ref);
  if (!share) return meta;
  const { title, description, image } = share;
  return {
    ...meta,
    openGraph: { ...meta.openGraph, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

export const dynamic = "force-dynamic";

// Paint under the notch (the sticky header and bottom bar pad back with env()). The browser
// bars follow the in-app theme through <BrowserChrome> in the root layout.
export const viewport: Viewport = {
  viewportFit: "cover",
};

export default async function SubscribePage({ searchParams }: { searchParams: Promise<SubscribeParams> }) {
  const params = await searchParams;
  const jar = await cookies();
  const orgId = await resolveRequestOrg();
  const moded = await quoteModeHref(params, orgId, jar.get(MODE_COOKIE)?.value);
  if (moded) redirect(moded);
  // A staff estimate link carries the quoted plan; it rides along to the stepper.
  if ((await customerFunnelUserId()) != null) redirect(newOrderHref(params));
  const data = await subscribePageData(params, { orgId, modeCookie: jar.get(MODE_COOKIE)?.value, refCookie: jar.get(REFERRAL_COOKIE)?.value });
  return <SubscribeView data={data} />;
}

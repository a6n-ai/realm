import type { Metadata } from "next";
import { ReferPageView } from "@/components/landing/refer-page-view";
import { pageMetaOf } from "@/lib/landing/meta";
import { referPageText } from "@/lib/landing/refer-meta";
import { referPageData } from "@/lib/landing/refer.page-data";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/refer.css";

// Reward settings change rarely; five minutes keeps the figures close to live without a DB read per view.
export const revalidate = 300;
export const dynamic = "error";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetaOf(referPageText(await loadReferralOffer()));
}

export default async function ReferPage({ params }: { params: Promise<{ org: string }> }) {
  return <ReferPageView {...await referPageData(await siteOrgId((await params).org))} />;
}

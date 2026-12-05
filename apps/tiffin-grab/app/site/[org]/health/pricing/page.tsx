import type { Metadata } from "next";
import { HealthPricingView } from "@/components/landing/health/pricing-view";
import { healthPricingPageData } from "@/lib/landing/health-pricing.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { HEALTH_PAGE_TEXT } from "@/lib/landing/page-text";
import { siteOrgId } from "@/lib/tenant/site-org";

export const metadata: Metadata = pageMetaOf(HEALTH_PAGE_TEXT.pricing);
export const revalidate = 300;
export const dynamic = "error";

export default async function HealthPricingPage({ params }: { params: Promise<{ org: string }> }) {
  return <HealthPricingView {...await healthPricingPageData(await siteOrgId((await params).org))} />;
}

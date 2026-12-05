import type { Metadata } from "next";
import { Suspense } from "react";
import { DeliverySection } from "@/components/landing/delivery-section";
import { HealthHomeView } from "@/components/landing/health/home-view";
import { START } from "@/components/landing/health/sections";
import { healthHomePageData } from "@/lib/landing/health-home.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { HEALTH_PAGE_TEXT } from "@/lib/landing/page-text";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/home.css";

export const metadata: Metadata = pageMetaOf(HEALTH_PAGE_TEXT.home);
export const revalidate = 3600;
export const dynamic = "error";

export default async function HealthHomePage({ params }: { params: Promise<{ org: string }> }) {
  const orgId = await siteOrgId((await params).org);
  return (
    <HealthHomeView
      {...await healthHomePageData(orgId)}
      delivery={<Suspense fallback={null}><DeliverySection orgId={orgId} meal="delivery" start={{ href: START, label: "Start a plan" }} /></Suspense>}
    />
  );
}

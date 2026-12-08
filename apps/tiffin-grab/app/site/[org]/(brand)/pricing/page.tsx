import type { Metadata } from "next";
import { Suspense } from "react";
import { LandingReviews } from "@/components/landing/landing-reviews";
import { PricingPageView } from "@/components/landing/pricing-page-view";
import { pageMetaOf } from "@/lib/landing/meta";
import { pricingPageData, pricingPageText } from "@/lib/landing/pricing.page-data";
import "@/components/landing/styles/pricing.css";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetaOf(await pricingPageText());
}
export const revalidate = 300;
export const dynamic = "error";

export default async function PricingPage() {
  return (
    <PricingPageView
      {...await pricingPageData()}
      // External Places fetch: a cache miss must not hold back the page.
      reviews={<Suspense fallback={null}><LandingReviews site="tiffingrab" /></Suspense>}
    />
  );
}

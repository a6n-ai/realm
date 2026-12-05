import type { Metadata } from "next";
import { Suspense } from "react";
import { DeliverySection } from "@/components/landing/delivery-section";
import { HomePageView } from "@/components/landing/home-page-view";
import { HeroRating, LandingReviews } from "@/components/landing/landing-reviews";
import { homeBusinessLd, homePageData, homePageText } from "@/lib/landing/home.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/home.css";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetaOf(await homePageText());
}
export const revalidate = 300;
export const dynamic = "error";

// Google's rating streams in like the hero line, so the schema waits in Suspense instead of holding the page.
async function BusinessSchema() {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: await homeBusinessLd() }} />;
}

export default async function LandingPage({ params }: { params: Promise<{ org: string }> }) {
  const orgId = await siteOrgId((await params).org);
  return (
    <HomePageView
      {...await homePageData(orgId)}
      schema={<Suspense fallback={null}><BusinessSchema /></Suspense>}
      // The Google line streams in above the headline; hold its 44px row so the hero does not jump (CLS).
      heroRating={<Suspense fallback={<div aria-hidden className="min-h-11" />}><HeroRating site="tiffingrab" /></Suspense>}
      delivery={<DeliverySection orgId={orgId} />}
      // A cache miss calls Google: it must not hold back the rest of the page.
      reviews={<Suspense fallback={null}><LandingReviews site="tiffingrab" /></Suspense>}
    />
  );
}

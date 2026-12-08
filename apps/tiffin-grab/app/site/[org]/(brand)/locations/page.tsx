import type { Metadata } from "next";
import { Suspense } from "react";
import { DeliverySection } from "@/components/landing/delivery-section";
import { LandingReviews } from "@/components/landing/landing-reviews";
import { LocationsPageView } from "@/components/landing/locations-page-view";
import { locationsPageData } from "@/lib/landing/locations.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/locations.css";
import "@/components/landing/styles/menu.css";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.locations);
export const revalidate = 3600;
export const dynamic = "error";

export default async function LocationsPage({ params }: { params: Promise<{ org: string }> }) {
  const orgId = await siteOrgId((await params).org);
  return (
    <LocationsPageView
      {...await locationsPageData(orgId)}
      delivery={<DeliverySection heading="h1" orgId={orgId} />}
      // External Places fetch: a cache miss must not hold back the page.
      reviews={<Suspense fallback={null}><LandingReviews site="tiffingrab" /></Suspense>}
    />
  );
}

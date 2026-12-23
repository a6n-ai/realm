import { createFileRoute } from "@tanstack/react-router";
import { DeliverySectionView } from "@/components/landing/delivery-section-view";
import { LocationsPageView } from "@/components/landing/locations-page-view";
import { LandingReviewsView } from "@/components/landing/review-stars";
import locationsCss from "@/components/landing/styles/locations.css?url";
import menuCss from "@/components/landing/styles/menu.css?url";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead, withSheets } from "../../lib/page-head";
import { loadLocationsPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/locations")({
  preload: false,
  loader: () => loadLocationsPage(),
  head: ({ loaderData }) => (loaderData ? withSheets(pageHead(BRAND_PAGES.locations, loaderData.origin), locationsCss, menuCss) : {}),
  component: Page,
});

function Page() {
  const { page, delivery, summary, origin } = Route.useLoaderData();
  return <LocationsPageView {...page} origin={origin} delivery={<DeliverySectionView heading="h1" {...delivery} />} reviews={<LandingReviewsView summary={summary} />} />;
}

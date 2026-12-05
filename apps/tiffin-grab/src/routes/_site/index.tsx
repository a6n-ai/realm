import { createFileRoute, notFound } from "@tanstack/react-router";
import { DeliverySectionView } from "@/components/landing/delivery-section-view";
import { HomePageView } from "@/components/landing/home-page-view";
import { HeroRatingView, LandingReviewsView } from "@/components/landing/review-stars";
import homeCss from "@/components/landing/styles/home.css?url";
import { pageHead, withSheets } from "../../lib/page-head";
import { loadHomePage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/")({
  loader: async () => {
    const data = await loadHomePage();
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData }) => (loaderData ? withSheets(pageHead(loaderData.text, loaderData.origin), homeCss) : {}),
  component: Page,
});

function Page() {
  const { page, businessLd, summary, delivery } = Route.useLoaderData();
  return (
    <HomePageView
      {...page}
      schema={<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: businessLd }} />}
      heroRating={<HeroRatingView summary={summary} />}
      delivery={<DeliverySectionView {...delivery} />}
      reviews={<LandingReviewsView summary={summary} />}
    />
  );
}

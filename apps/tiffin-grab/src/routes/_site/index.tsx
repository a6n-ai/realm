import { createFileRoute } from "@tanstack/react-router";
import { DeliverySectionView } from "@/components/landing/delivery-section-view";
import { HealthHomeView } from "@/components/landing/health/home-view";
import { START } from "@/components/landing/health/sections";
import { HomePageView } from "@/components/landing/home-page-view";
import { HeroRatingView, LandingReviewsView } from "@/components/landing/review-stars";
import homeCss from "@/components/landing/styles/home.css?url";
import { HEALTH_PAGE_TEXT } from "@/lib/landing/page-text";
import { pageHead, withSheets } from "../../lib/page-head";
import { loadHomePage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/")({
  preload: false,
  loader: () => loadHomePage(),
  head: ({ loaderData }) => (loaderData ? withSheets(pageHead(loaderData.site === "health" ? HEALTH_PAGE_TEXT.home : loaderData.text, loaderData.origin), homeCss) : {}),
  component: Page,
});

function Page() {
  const data = Route.useLoaderData();
  if (data.site === "health") {
    return <HealthHomeView {...data.page} delivery={<DeliverySectionView {...data.delivery} meal="delivery" start={{ href: START, label: "Start a plan" }} />} />;
  }
  const { page, businessLd, summary, delivery } = data;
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

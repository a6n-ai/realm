import { createFileRoute } from "@tanstack/react-router";
import { HealthPricingView } from "@/components/landing/health/pricing-view";
import { PricingPageView } from "@/components/landing/pricing-page-view";
import { LandingReviewsView } from "@/components/landing/review-stars";
import pricingCss from "@/components/landing/styles/pricing.css?url";
import { HEALTH_PAGE_TEXT } from "@/lib/landing/page-text";
import { pageHead, withSheets } from "../../../lib/page-head";
import { loadPricingPage } from "../../../lib/site.fns";

export const Route = createFileRoute("/_site/pricing/")({
  preload: false,
  loader: () => loadPricingPage(),
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    return loaderData.site === "health" ? pageHead(HEALTH_PAGE_TEXT.pricing, loaderData.origin) : withSheets(pageHead(loaderData.text, loaderData.origin), pricingCss);
  },
  component: Page,
});

function Page() {
  const data = Route.useLoaderData();
  if (data.site === "health") return <HealthPricingView {...data.page} />;
  return <PricingPageView {...data.page} reviews={<LandingReviewsView summary={data.summary} />} />;
}

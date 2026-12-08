import { createFileRoute, notFound } from "@tanstack/react-router";
import { ReviewsPageView } from "@/components/landing/reviews-page-view";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead } from "../../lib/page-head";
import { loadReviewsPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/reviews")({
  preload: false,
  loader: async () => {
    const data = await loadReviewsPage();
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData }) => (loaderData ? pageHead(BRAND_PAGES.reviews, loaderData.origin) : {}),
  component: Page,
});

function Page() {
  const { page, origin } = Route.useLoaderData();
  return <ReviewsPageView {...page} origin={origin} />;
}

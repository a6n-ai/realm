import { createFileRoute } from "@tanstack/react-router";
import { AboutPageView } from "@/components/landing/about-page-view";
import pricingCss from "@/components/landing/styles/pricing.css?url";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead, withSheets } from "../../lib/page-head";
import { loadAboutPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/about")({
  preload: false,
  loader: () => loadAboutPage(),
  head: ({ loaderData }) => (loaderData ? withSheets(pageHead(BRAND_PAGES.about, loaderData.origin), pricingCss) : {}),
  component: Page,
});

function Page() {
  return <AboutPageView {...Route.useLoaderData()} />;
}

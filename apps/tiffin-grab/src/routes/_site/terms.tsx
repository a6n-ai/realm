import { createFileRoute } from "@tanstack/react-router";
import { TermsPageView } from "@/components/landing/terms-page-view";
import { legalHoursRow } from "@/components/marketing/legal";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead, withBreadcrumb } from "../../lib/page-head";
import { loadPolicyPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/terms")({
  loader: () => loadPolicyPage(),
  head: ({ loaderData }) => (loaderData ? withBreadcrumb(pageHead(BRAND_PAGES.terms, loaderData.origin), loaderData.origin, "Terms", "/terms") : {}),
  component: Page,
});

function Page() {
  const { hours } = Route.useLoaderData();
  return <TermsPageView hours={hours ? legalHoursRow(hours) : null} />;
}

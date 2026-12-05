import { createFileRoute } from "@tanstack/react-router";
import { TermsPageView } from "@/components/landing/terms-page-view";
import { legalHoursRow } from "@/components/marketing/legal";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead } from "../../lib/page-head";
import { loadPolicyPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/terms")({
  loader: () => loadPolicyPage(),
  head: ({ loaderData }) => (loaderData ? pageHead(BRAND_PAGES.terms, loaderData.origin) : {}),
  component: Page,
});

function Page() {
  const { hours } = Route.useLoaderData();
  return <TermsPageView hours={hours ? legalHoursRow(hours) : null} />;
}

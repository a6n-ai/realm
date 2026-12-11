import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPageView } from "@/components/landing/privacy-page-view";
import { legalHoursRow } from "@/components/marketing/legal";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead, withBreadcrumb } from "../../lib/page-head";
import { loadPolicyPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/privacy")({
  loader: () => loadPolicyPage(),
  head: ({ loaderData }) => (loaderData ? withBreadcrumb(pageHead(BRAND_PAGES.privacy, loaderData.origin), loaderData.origin, "Privacy policy", "/privacy") : {}),
  component: Page,
});

function Page() {
  const { hours } = Route.useLoaderData();
  return <PrivacyPageView hours={hours ? legalHoursRow(hours) : null} />;
}

import { createFileRoute } from "@tanstack/react-router";
import { RefundPageView } from "@/components/landing/refund-page-view";
import { legalHoursRow } from "@/components/marketing/legal";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead, withBreadcrumb } from "../../lib/page-head";
import { loadPolicyPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/refund-policy")({
  loader: () => loadPolicyPage(),
  head: ({ loaderData }) => (loaderData ? withBreadcrumb(pageHead(BRAND_PAGES.refundPolicy, loaderData.origin), loaderData.origin, "Refund policy", "/refund-policy") : {}),
  component: Page,
});

function Page() {
  const { hours } = Route.useLoaderData();
  return <RefundPageView hours={hours ? legalHoursRow(hours) : null} />;
}

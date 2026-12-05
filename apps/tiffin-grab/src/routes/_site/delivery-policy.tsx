import { createFileRoute } from "@tanstack/react-router";
import { DeliveryPolicyPageView } from "@/components/landing/delivery-policy-page-view";
import { legalHoursRow } from "@/components/marketing/legal";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead } from "../../lib/page-head";
import { loadDeliveryPolicyPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/delivery-policy")({
  loader: () => loadDeliveryPolicyPage(),
  head: ({ loaderData }) => (loaderData ? pageHead(BRAND_PAGES.deliveryPolicy, loaderData.origin) : {}),
  component: Page,
});

function Page() {
  const { page, hours } = Route.useLoaderData();
  return <DeliveryPolicyPageView {...page} hours={hours ? legalHoursRow(hours) : null} />;
}

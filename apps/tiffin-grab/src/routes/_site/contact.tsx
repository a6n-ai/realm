import { createFileRoute } from "@tanstack/react-router";
import { contactHoursRow, ContactPageView } from "@/components/landing/contact-page-view";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead } from "../../lib/page-head";
import { loadContactPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/contact")({
  loader: () => loadContactPage(),
  head: ({ loaderData }) => (loaderData ? pageHead(BRAND_PAGES.contact, loaderData.origin) : {}),
  component: Page,
});

function Page() {
  const { page, hours, origin } = Route.useLoaderData();
  return <ContactPageView {...page} origin={origin} hours={hours ? contactHoursRow(hours) : null} />;
}

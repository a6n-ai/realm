import { createFileRoute } from "@tanstack/react-router";
import { LegalHubView } from "@/components/landing/legal-hub-view";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead } from "../../lib/page-head";
import { loadPolicyPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/legal")({
  loader: () => loadPolicyPage(),
  head: ({ loaderData }) => (loaderData ? pageHead(BRAND_PAGES.legal, loaderData.origin) : {}),
  component: Page,
});

function Page() {
  return <LegalHubView />;
}

import { createFileRoute } from "@tanstack/react-router";
import { ReferPageView } from "@/components/landing/refer-page-view";
import referCss from "@/components/landing/styles/refer.css?url";
import { pageHead, withSheets } from "../../../lib/page-head";
import { loadReferPage } from "../../../lib/site.fns";

export const Route = createFileRoute("/_site/refer/")({
  loader: () => loadReferPage(),
  head: ({ loaderData }) => (loaderData ? withSheets(pageHead(loaderData.text, loaderData.origin), referCss) : {}),
  component: Page,
});

function Page() {
  const { page, origin } = Route.useLoaderData();
  return <ReferPageView {...page} origin={origin} />;
}

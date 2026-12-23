import { createFileRoute, notFound } from "@tanstack/react-router";
import { SizePageView } from "@/components/landing/size-page-view";
import pricingCss from "@/components/landing/styles/pricing.css?url";
import { pageHead, withSheets } from "../../../lib/page-head";
import { loadSizePage } from "../../../lib/site.fns";

export const Route = createFileRoute("/_site/pricing/$size")({
  loader: async ({ params }) => {
    const data = await loadSizePage({ data: params.size });
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData }) => (loaderData ? withSheets(pageHead(loaderData.page.text, loaderData.origin), pricingCss) : {}),
  component: Page,
});

function Page() {
  const { key, text: _text, ...data } = Route.useLoaderData().page;
  return <SizePageView sizeKey={key} {...data} />;
}

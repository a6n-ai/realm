import { createFileRoute, notFound } from "@tanstack/react-router";
import { FaqView } from "@/components/landing/faq-view";
import { HealthFaqView } from "@/components/landing/health/faq-view";
import { FAQ_PAGE } from "@/lib/landing/faq-meta";
import { pageHead } from "../../lib/page-head";
import { loadFaqPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/faq")({
  loader: async () => {
    const page = await loadFaqPage();
    if (!page) throw notFound();
    return page;
  },
  head: ({ loaderData }) => (loaderData ? pageHead(FAQ_PAGE[loaderData.site], loaderData.origin) : {}),
  component: FaqPage,
});

function FaqPage() {
  const { site, groups, schemaOrigin } = Route.useLoaderData();
  return site === "health" ? <HealthFaqView groups={groups} origin={schemaOrigin} /> : <FaqView groups={groups} origin={schemaOrigin} />;
}

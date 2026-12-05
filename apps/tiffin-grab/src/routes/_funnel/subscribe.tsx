import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(public)/subscribe/loading";
import { SubscribeView } from "@/components/wizard/subscribe-view";
import { SUBSCRIBE_PAGE } from "@/lib/wizard/subscribe-meta";
import { loadSubscribe } from "../../lib/funnel-pages.fns";
import { pageHead } from "../../lib/page-head";

export const Route = createFileRoute("/_funnel/subscribe")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadSubscribe({ data: deps }),
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const head = pageHead(SUBSCRIBE_PAGE, loaderData.origin, loaderData.share ?? undefined);
    // Paint under the notch, as the Next page's viewport export does.
    return { ...head, meta: [{ name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" }, ...head.meta] };
  },
  pendingComponent: Loading,
  component: function Subscribe() {
    return <SubscribeView data={Route.useLoaderData().page} />;
  },
});

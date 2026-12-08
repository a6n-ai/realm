import { createFileRoute } from "@tanstack/react-router";
import { FriendPageView } from "@/components/landing/friend-page-view";
import referCss from "@/components/landing/styles/refer.css?url";
import { pageHead, withSheets } from "../../../lib/page-head";
import { loadFriendPage } from "../../../lib/site.fns";

export const Route = createFileRoute("/_site/refer/$code")({
  loader: ({ params }) => loadFriendPage({ data: params.code }),
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { page, origin } = loaderData;
    if (!page.share) return withSheets(pageHead(page.text, origin), referCss);
    // A shared card is personal: never indexed.
    const head = pageHead(page.text, origin, page.share);
    return withSheets({ ...head, meta: [...head.meta, { name: "robots", content: "noindex" }] }, referCss);
  },
  component: Page,
});

function Page() {
  return <FriendPageView data={Route.useLoaderData().page} />;
}

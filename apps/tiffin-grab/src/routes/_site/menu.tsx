import { createFileRoute, notFound } from "@tanstack/react-router";
import { MenuPageView } from "@/components/landing/menu-page-view";
import menuCss from "@/components/landing/styles/menu.css?url";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { pageHead, withSheets } from "../../lib/page-head";
import { loadMenuPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/menu")({
  loader: async () => {
    const data = await loadMenuPage();
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData }) => (loaderData ? withSheets(pageHead(BRAND_PAGES.menu, loaderData.origin), menuCss) : {}),
  component: Page,
});

function Page() {
  return <MenuPageView {...Route.useLoaderData().page} />;
}

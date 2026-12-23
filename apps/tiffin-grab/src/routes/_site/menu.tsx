import { createFileRoute } from "@tanstack/react-router";
import { HealthMenuView } from "@/components/landing/health/menu-view";
import { MenuPageView } from "@/components/landing/menu-page-view";
import homeCss from "@/components/landing/styles/home.css?url";
import menuCss from "@/components/landing/styles/menu.css?url";
import { BRAND_PAGES, HEALTH_PAGE_TEXT } from "@/lib/landing/page-text";
import { pageHead, withSheets } from "../../lib/page-head";
import { loadMenuPage } from "../../lib/site.fns";

export const Route = createFileRoute("/_site/menu")({
  loader: () => loadMenuPage(),
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    if (loaderData.site === "health") return withSheets(pageHead(HEALTH_PAGE_TEXT.menu, loaderData.origin), menuCss, homeCss);
    return withSheets(pageHead(BRAND_PAGES.menu, loaderData.origin), menuCss);
  },
  component: Page,
});

function Page() {
  const data = Route.useLoaderData();
  return data.site === "health" ? <HealthMenuView {...data.page} /> : <MenuPageView {...data.page} />;
}

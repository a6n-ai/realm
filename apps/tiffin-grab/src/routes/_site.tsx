import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppCurrencyProvider } from "@/components/app-currency";
import { NavRatingView } from "@/components/landing/nav-rating-view";
import { PublicFooterView, PublicShellView } from "@/components/landing/public-shell-view";
import { NotFoundContent } from "@/components/landing/not-found-content";
import healthCss from "@/components/landing/styles/health.css?url";
import { notFoundHead } from "../lib/page-head";
import { loadSiteShell } from "../lib/site.fns";

// The public sites' layout, as app/site/[org] has it: one shell, with HealthGrab's own look on health.
export const Route = createFileRoute("/_site")({
  loader: () => loadSiteShell(),
  // Moving between public pages keeps the header and footer it has.
  staleTime: 5 * 60_000,
  head: ({ loaderData, match }) => ({
    // The page that was not found cannot name itself, so the title and share cards are the missing page's.
    ...(match.status === "notFound" && loaderData ? notFoundHead(loaderData.origin) : {}),
    ...(loaderData?.site === "health"
      ? {
          links: [
            { rel: "stylesheet", href: healthCss },
            { rel: "icon", href: "/brand/healthgrab-icon.svg", type: "image/svg+xml", sizes: "any" },
            { rel: "apple-touch-icon", href: "/brand/healthgrab-apple-touch.png" },
          ],
        }
      : {}),
  }),
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
  notFoundComponent: () => (
    <Shell>
      <NotFoundContent />
    </Shell>
  ),
});

function Shell({ children }: { children: React.ReactNode }) {
  const { site, chrome, footer, rating, currency } = Route.useLoaderData();
  const health = site === "health";
  return (
    <AppCurrencyProvider currency={currency}>
      {/* display: contents keeps the wrapper out of layout. data-site turns on a site's own tokens, shell included. */}
      <div data-site={health ? "healthgrab" : "tiffingrab"} className={health ? "contents tg-font-hg-display tg-font-hg-script" : "contents"}>
        <PublicShellView site={site} chrome={chrome} rating={<NavRatingView summary={rating} />} footer={<PublicFooterView site={site} faq={chrome.faq} {...footer} />}>
          {children}
        </PublicShellView>
      </div>
    </AppCurrencyProvider>
  );
}

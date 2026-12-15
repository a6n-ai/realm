import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { PAGE } from "../components/home/parts";
import { SiteHeader } from "../components/site/site-header";
import wordmark from "../assets/icons/wordmark.svg";
import wordmarkFooter from "../assets/icons/wordmark-footer.svg";
import { referralOfferFn } from "../lib/coins/coins.fns";
import { getViewer } from "../lib/auth/shell.fns";
import { getSiteUrls } from "../lib/site.fns";
import { publicPromosFn } from "../lib/promotions/promotions.fns";
import { PROMOS_NONE } from "../lib/promotions/public";
import { PromoBar, PromoPopup } from "../components/site/promos";

const NAV_LINK =
  "inline-flex h-11 md:h-9 items-center rounded-md px-2.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring data-[status=active]:text-foreground";

function Wordmark({ small }: { small?: boolean }) {
  return (
    <Link to="/" className="inline-flex min-h-11 items-center rounded-sm transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-ring">
      <img src={small ? wordmarkFooter : wordmark} alt="Ghar Ka" width={small ? 116 : 150} height={small ? 34 : 44} />
    </Link>
  );
}

function SectionLinks({ refer }: { refer: boolean }) {
  return (
    <>
      <Link to="/plans" className={NAV_LINK}>
        Meal plans
      </Link>
      <Link to="/menu" className={NAV_LINK}>
        Menu
      </Link>
      <Link to="/dishes" className={NAV_LINK}>
        Dishes
      </Link>
      <Link to="/about" className={NAV_LINK}>
        About
      </Link>
      {refer && (
        <Link to="/refer" activeOptions={{ exact: true }} className={NAV_LINK}>
          Refer a friend
        </Link>
      )}
    </>
  );
}

function PublicLayout() {
  const { appUrl, offer, promos, viewer } = Route.useLoaderData();
  const onPlan = useLocation().pathname === "/plan";
  // Plain anchor: log-in lives on the app host.
  const login = new URL("/login", appUrl).href;
  return (
    <div data-public className="flex min-h-svh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-card">
        Skip to content
      </a>
      {promos.bar ? <PromoBar promo={promos.bar} /> : null}
      <SiteHeader
        login={login}
        quiet={onPlan}
        viewer={viewer}
        refer={Boolean(offer)}
        link={({ to, hash, className, children, onClick, ...rest }) => (
          <Link to={to} hash={hash} activeOptions={{ includeHash: true, exact: to === "/refer" }} className={className} onClick={onClick} {...rest}>
            {children}
          </Link>
        )}
      />
      <div id="main" tabIndex={-1} className="flex flex-1 flex-col focus:outline-none">
        <Outlet />
      </div>
      {/* The plan flow has its own bottom bar on a phone; the footer waits until the visitor is out of it. */}
      <footer className={cn(onPlan && "max-lg:hidden")}>
        <div className={cn(PAGE, "flex flex-col gap-3 py-8 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center")}>
          <div>
            <Wordmark small />
          </div>
          <nav aria-label="Footer" className="-mx-2.5 flex flex-wrap">
            <SectionLinks refer={Boolean(offer)} />
            <Link to="/privacy" className={NAV_LINK}>
              Privacy
            </Link>
            <Link to="/terms" className={NAV_LINK}>
              Terms
            </Link>
          </nav>
          <p className="type-caption text-muted-foreground lg:text-right">© Ghar Ka Meal Plan 2026</p>
        </div>
      </footer>
      {promos.popup ? <PromoPopup promo={promos.popup} /> : null}
    </div>
  );
}

export const Route = createFileRoute("/_public")({
  // The referral entry shows only while the program is on; promotions change from the staff page.
  // Failing to read any of them must not take the site down; a failed viewer lookup shows Log in.
  loader: async () => {
    const [urls, promos, offer, viewer] = await Promise.all([
      getSiteUrls(),
      publicPromosFn().catch(() => PROMOS_NONE),
      referralOfferFn({ data: {} }).catch(() => null),
      getViewer().catch(() => null),
    ]);
    return { ...urls, promos, offer, viewer };
  },
  staleTime: 60_000,
  component: PublicLayout,
});

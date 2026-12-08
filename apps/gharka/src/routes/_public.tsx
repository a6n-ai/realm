import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { getSiteUrls } from "../lib/site.fns";

const NAV_LINK =
  "inline-flex h-9 items-center rounded-md px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[status=active]:text-foreground";

// shortcut: the wordmark is set in Outfit, until the logo SVG is exported from Figma.
function Wordmark() {
  return (
    <Link to="/" className="rounded-sm type-h3 font-bold tracking-tight whitespace-nowrap text-brand focus-visible:outline-2 focus-visible:outline-ring">
      ghar ka
    </Link>
  );
}

function SectionLinks({ className }: { className?: string }) {
  return (
    <>
      <Link to="/" hash="plans" activeOptions={{ includeHash: true }} className={cn(NAV_LINK, className)}>
        Meal plans
      </Link>
      <Link to="/" hash="menu" activeOptions={{ includeHash: true }} className={cn(NAV_LINK, className)}>
        Menu
      </Link>
      <Link to="/about" className={cn(NAV_LINK, className)}>
        About
      </Link>
    </>
  );
}

function PublicLayout() {
  const { appUrl } = Route.useLoaderData();
  return (
    <div className="flex min-h-svh flex-col">
      <header>
        <div className="mx-auto flex max-w-[84rem] items-center justify-between gap-2 px-5 py-4 sm:px-8">
          <Wordmark />
          <nav aria-label="Main" className="flex items-center gap-1">
            <SectionLinks className="max-md:hidden" />
            {/* Plain anchors: these pages live on the app host. */}
            <a href={new URL("/login", appUrl).href} className={cn(NAV_LINK, "md:ml-6")}>
              Log in
            </a>
            <a href={new URL("/signup", appUrl).href} className={cn(buttonVariants({ size: "lg" }), "h-11 px-5")}>
              Start today
            </a>
          </nav>
        </div>
      </header>
      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>
      <footer>
        <div className="mx-auto flex max-w-[84rem] flex-col gap-3 px-5 py-8 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
          <Wordmark />
          <nav aria-label="Footer" className="-mx-2.5 flex flex-wrap">
            <SectionLinks />
            <Link to="/privacy" className={NAV_LINK}>
              Privacy
            </Link>
            <Link to="/terms" className={NAV_LINK}>
              Terms
            </Link>
          </nav>
          <p className="type-caption text-muted-foreground">Placeholder site. Nothing here is final. © Ghar Ka Meal Plan 2026</p>
        </div>
      </footer>
    </div>
  );
}

export const Route = createFileRoute("/_public")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  component: PublicLayout,
});

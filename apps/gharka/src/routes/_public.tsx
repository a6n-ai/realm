import { buttonVariants } from "@foundry/ui/button";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { getSiteUrls } from "../lib/site.fns";

const NAV_LINK =
  "inline-flex h-9 items-center rounded-md px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[status=active]:text-foreground";

function PublicLayout() {
  const { appUrl } = Route.useLoaderData();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-5 py-3 sm:px-8">
          <Link to="/" className="rounded-sm type-h3 font-bold lowercase tracking-tight text-brand focus-visible:outline-2 focus-visible:outline-ring">
            Gharka
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1">
            <Link to="/about" className={NAV_LINK}>
              About
            </Link>
            {/* Plain anchors: these pages live on the app host. */}
            <a href={new URL("/login", appUrl).href} className={NAV_LINK}>
              Sign in
            </a>
            <a href={new URL("/signup", appUrl).href} className={buttonVariants({ size: "lg" })}>
              Sign up
            </a>
          </nav>
        </div>
      </header>
      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p className="type-caption text-muted-foreground">Placeholder site. Nothing here is final.</p>
          <nav aria-label="Footer" className="-mx-2.5 flex">
            <Link to="/about" className={NAV_LINK}>
              About
            </Link>
            <Link to="/privacy" className={NAV_LINK}>
              Privacy
            </Link>
            <Link to="/terms" className={NAV_LINK}>
              Terms
            </Link>
          </nav>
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

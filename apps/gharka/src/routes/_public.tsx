import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { PAGE } from "../components/home/parts";
import wordmark from "../assets/icons/wordmark.svg";
import wordmarkFooter from "../assets/icons/wordmark-footer.svg";
import { getSiteUrls } from "../lib/site.fns";

const NAV_LINK =
  "inline-flex h-11 md:h-9 items-center rounded-md px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[status=active]:text-foreground";

function Wordmark({ small }: { small?: boolean }) {
  return (
    <Link to="/" className="inline-flex min-h-11 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
      <img src={small ? wordmarkFooter : wordmark} alt="Ghar Ka" width={small ? 116 : 150} height={small ? 34 : 44} />
    </Link>
  );
}

function SectionLinks() {
  return (
    <>
      <Link to="/" hash="plans" activeOptions={{ includeHash: true }} className={NAV_LINK}>
        Meal plans
      </Link>
      <Link to="/menu" className={NAV_LINK}>
        Menu
      </Link>
      <Link to="/about" className={NAV_LINK}>
        About
      </Link>
    </>
  );
}

function MobileMenu({ login }: { login: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" aria-label="Menu" className="grid size-11 place-items-center rounded-full md:hidden" />}>
        <Menu aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 [&_[role=menuitem]]:min-h-11">
        <DropdownMenuItem render={<Link to="/" hash="plans" />}>Meal plans</DropdownMenuItem>
        <DropdownMenuItem render={<Link to="/menu" />}>Menu</DropdownMenuItem>
        <DropdownMenuItem render={<Link to="/about" />}>About</DropdownMenuItem>
        <DropdownMenuItem render={<a href={login} />}>Log in</DropdownMenuItem>
        <DropdownMenuItem render={<Link to="/plan" />}>Start today</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PublicLayout() {
  const { appUrl } = Route.useLoaderData();
  // Plain anchor: log-in lives on the app host.
  const login = new URL("/login", appUrl).href;
  return (
    <div data-public className="flex min-h-svh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-card">
        Skip to content
      </a>
      <header>
        <div className={cn(PAGE, "flex h-20 items-center justify-between gap-2 md:grid md:grid-cols-[1fr_auto_1fr] lg:h-26")}>
          <div>
            <Wordmark />
          </div>
          <nav aria-label="Main" data-nav className="flex gap-1 max-md:hidden lg:gap-4">
            <SectionLinks />
          </nav>
          <div className="flex items-center gap-4 justify-self-end max-md:hidden">
            <a href={login} className={NAV_LINK}>
              Log in
            </a>
            <Link to="/plan" data-cta className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full px-6")}>
              Start today
            </Link>
          </div>
          <MobileMenu login={login} />
        </div>
      </header>
      <div id="main" tabIndex={-1} className="flex flex-1 flex-col focus:outline-none">
        <Outlet />
      </div>
      <footer>
        <div className={cn(PAGE, "flex flex-col gap-3 py-8 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center")}>
          <div>
            <Wordmark small />
          </div>
          <nav aria-label="Footer" className="-mx-2.5 flex flex-wrap">
            <SectionLinks />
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
    </div>
  );
}

export const Route = createFileRoute("/_public")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  component: PublicLayout,
});

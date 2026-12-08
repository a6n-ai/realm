import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { PAGE } from "../components/home/parts";
import { getSiteUrls } from "../lib/site.fns";

const NAV_LINK =
  "inline-flex h-9 items-center rounded-md px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[status=active]:text-foreground";

// shortcut: the wordmark is set in Outfit, until the logo SVG is exported from Figma.
function Wordmark() {
  return (
    <Link to="/" className="rounded-sm type-h2 font-bold tracking-tight whitespace-nowrap text-brand focus-visible:outline-2 focus-visible:outline-ring">
      ghar ka
    </Link>
  );
}

function SectionLinks() {
  return (
    <>
      <Link to="/" hash="plans" activeOptions={{ includeHash: true }} className={NAV_LINK}>
        Meal plans
      </Link>
      <Link to="/" hash="menu" activeOptions={{ includeHash: true }} className={NAV_LINK}>
        Menu
      </Link>
      <Link to="/about" className={NAV_LINK}>
        About
      </Link>
    </>
  );
}

function MobileMenu({ login, signup }: { login: string; signup: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" aria-label="Menu" className="grid size-11 place-items-center rounded-full md:hidden" />}>
        <Menu aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 [&_[role=menuitem]]:min-h-11">
        <DropdownMenuItem render={<Link to="/" hash="plans" />}>Meal plans</DropdownMenuItem>
        <DropdownMenuItem render={<Link to="/" hash="menu" />}>Menu</DropdownMenuItem>
        <DropdownMenuItem render={<Link to="/about" />}>About</DropdownMenuItem>
        <DropdownMenuItem render={<a href={login} />}>Log in</DropdownMenuItem>
        <DropdownMenuItem render={<a href={signup} />}>Start today</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PublicLayout() {
  const { appUrl } = Route.useLoaderData();
  // Plain anchors: these pages live on the app host.
  const login = new URL("/login", appUrl).href;
  const signup = new URL("/signup", appUrl).href;
  return (
    <div className="flex min-h-svh flex-col">
      <header>
        <div className={cn(PAGE, "flex h-20 items-center justify-between gap-2 md:grid md:grid-cols-[1fr_auto_1fr] lg:h-26")}>
          <div>
            <Wordmark />
          </div>
          <nav aria-label="Main" className="flex gap-1 max-md:hidden lg:gap-4">
            <SectionLinks />
          </nav>
          <div className="flex items-center gap-4 justify-self-end max-md:hidden">
            <a href={login} className={NAV_LINK}>
              Log in
            </a>
            <a href={signup} className={cn(buttonVariants({ size: "lg" }), "h-12 px-6")}>
              Start today
            </a>
          </div>
          <MobileMenu login={login} signup={signup} />
        </div>
      </header>
      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>
      <footer>
        <div className={cn(PAGE, "flex flex-col gap-3 py-8 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center")}>
          <div>
            <Wordmark />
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
          <p className="type-caption text-muted-foreground lg:text-right">Placeholder site. Nothing here is final. © Ghar Ka Meal Plan 2026</p>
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

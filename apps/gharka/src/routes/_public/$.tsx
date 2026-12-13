import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, notFound, rootRouteId } from "@tanstack/react-router";
import { TEXT_LINK } from "../../components/catalog/parts";
import { APP_PREFIX } from "../../lib/hosts";

/** Any unknown public address: a 404 that keeps the header and footer. */
export const Route = createFileRoute("/_public/$")({
  loader: ({ location }) => {
    // The app host has no public pages, so its unknown paths stay with the root's 404.
    throw notFound(location.pathname.startsWith(`${APP_PREFIX}/`) ? { routeId: rootRouteId } : undefined);
  },
  head: () => ({ meta: [{ title: "Page not found - Gharka" }, { name: "robots", content: "noindex" }] }),
  notFoundComponent: () => (
    <main className="grid flex-1 place-content-center justify-items-center gap-4 px-5 py-24 text-center">
      <h1 className="type-h2 font-bold">Page not found</h1>
      <p className="max-w-sm type-body text-muted-foreground">It does not exist or has moved.</p>
      <Link data-cta to="/" className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full px-6")}>
        Back to the start
      </Link>
      <p className="flex flex-wrap justify-center gap-x-5">
        <Link to="/plans" className={TEXT_LINK}>
          Meal plans
        </Link>
        <Link to="/menu" className={TEXT_LINK}>
          This week’s menu
        </Link>
        <Link to="/dishes" className={TEXT_LINK}>
          Every dish
        </Link>
      </p>
    </main>
  ),
});

import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { parseSearch, stringifySearch } from "./search";

export function getRouter() {
  const router = createRouter({ routeTree, parseSearch, stringifySearch, scrollRestoration: true, defaultPendingMs: 300, defaultPendingMinMs: 400, defaultPreload: "intent", defaultPreloadStaleTime: 10_000 });
  // How a revalidating bridged action, a plain function outside React, reaches the router.
  if (typeof window !== "undefined") (window as { __xpRouter?: typeof router }).__xpRouter = router;
  return router;
}

import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { pendingMsFor } from "./pending";
import { parseSearch, stringifySearch } from "./search";

export function getRouter() {
  const router = createRouter({ routeTree, parseSearch, stringifySearch, scrollRestoration: true, defaultPendingMs: 300, defaultPendingMinMs: 400, defaultPreload: "intent", defaultPreloadStaleTime: 10_000 });
  router.subscribe("onBeforeNavigate", ({ pathChanged, fromLocation, toLocation }) => {
    router.options.defaultPendingMs = pendingMsFor(pathChanged, fromLocation?.pathname, toLocation.pathname);
  });
  // How a revalidating bridged action, a plain function outside React, reaches the router.
  if (typeof window !== "undefined") (window as { __tgRouter?: typeof router }).__tgRouter = router;
  return router;
}

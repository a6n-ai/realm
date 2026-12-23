import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { parseSearch, stringifySearch } from "./search";

export function getRouter() {
  const router = createRouter({ routeTree, parseSearch, stringifySearch, scrollRestoration: true, defaultPendingMs: 300, defaultPendingMinMs: 400, defaultPreload: "intent", defaultPreloadStaleTime: 10_000 });
  // Keep the page painted on filter changes: a skeleton would drop focus and tab state.
  router.subscribe("onBeforeNavigate", ({ pathChanged }) => {
    router.options.defaultPendingMs = pathChanged ? 300 : Infinity;
  });
  // How a revalidating bridged action, a plain function outside React, reaches the router.
  if (typeof window !== "undefined") (window as { __tgRouter?: typeof router }).__tgRouter = router;
  return router;
}

import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { parseSearch, stringifySearch } from "./search";

export function getRouter() {
  const router = createRouter({ routeTree, parseSearch, stringifySearch, scrollRestoration: true, defaultPendingMs: 300, defaultPendingMinMs: 400 });
  // A filter or search change keeps the page painted while it loads, as Next does: the skeleton would drop focus and tab state.
  router.subscribe("onBeforeNavigate", ({ pathChanged }) => {
    router.options.defaultPendingMs = pathChanged ? 300 : Infinity;
  });
  // Bridged actions are plain functions outside React: this is how a revalidating one reaches the router.
  if (typeof window !== "undefined") (window as { __tgRouter?: typeof router }).__tgRouter = router;
  return router;
}

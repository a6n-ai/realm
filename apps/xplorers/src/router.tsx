import { keepPageOnFilter, navigationDefaults } from "@foundry/navigation/router";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { parseSearch, stringifySearch } from "./search";

export function getRouter() {
  const router = keepPageOnFilter(createRouter({ ...navigationDefaults, routeTree, parseSearch, stringifySearch }));
  // How a revalidating bridged action, a plain function outside React, reaches the router.
  if (typeof window !== "undefined") (window as { __xpRouter?: typeof router }).__xpRouter = router;
  return router;
}

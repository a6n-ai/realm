import { navigationDefaults } from "@foundry/navigation/router";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { pendingMsFor } from "./pending";
import { parseSearch, stringifySearch } from "./search";

export function getRouter() {
  const router = createRouter({ ...navigationDefaults, routeTree, parseSearch, stringifySearch });
  router.subscribe("onBeforeNavigate", ({ pathChanged, fromLocation, toLocation }) => {
    router.options.defaultPendingMs = pendingMsFor(pathChanged, fromLocation?.pathname, toLocation.pathname);
  });
  // How a revalidating bridged action, a plain function outside React, reaches the router.
  if (typeof window !== "undefined") (window as { __tgRouter?: typeof router }).__tgRouter = router;
  return router;
}

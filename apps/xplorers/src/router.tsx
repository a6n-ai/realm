import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { parseSearch, stringifySearch } from "./search";

export function getRouter() {
  return createRouter({ routeTree, parseSearch, stringifySearch, scrollRestoration: true, defaultPendingMs: 300, defaultPendingMinMs: 400, defaultPreload: "intent", defaultPreloadStaleTime: 10_000 });
}

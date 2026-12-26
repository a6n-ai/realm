import { keepPageOnFilter, navigationDefaults } from "@foundry/navigation/router";
import { createRouter, ErrorComponent, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { isStaleBuildError, promptReload } from "./lib/stale-build";
import { routeTree } from "./routeTree.gen";

function RouteError(props: ErrorComponentProps) {
  const stale = isStaleBuildError(props.error);
  useEffect(() => {
    if (stale) promptReload();
  }, [stale]);
  return stale ? null : <ErrorComponent {...props} />;
}

export function getRouter() {
  // Vite fires this when a lazy route chunk from an older build 404s.
  if (typeof window !== "undefined") window.addEventListener("vite:preloadError", promptReload);
  return keepPageOnFilter(createRouter({ ...navigationDefaults, routeTree, defaultErrorComponent: RouteError }));
}

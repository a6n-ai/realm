import { createRouter, ErrorComponent, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { pageTransition, toInternal, toPublic } from "./lib/hosts";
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
  return createRouter({
    routeTree,
    rewrite: { input: ({ url }) => toInternal(url), output: ({ url }) => toPublic(url) },
    scrollRestoration: true,
    defaultViewTransition: pageTransition(typeof window === "undefined" ? undefined : window.location.hostname),
    defaultErrorComponent: RouteError,
    defaultPendingMs: 300,
    defaultPendingMinMs: 400,
  });
}

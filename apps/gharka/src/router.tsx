import { createRouter, ErrorComponent, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { staffNavigating } from "./components/shell/staff-context";
import { pageTransition, toInternal, toPublic } from "./lib/hosts";
import { autoReloadSpent, isStaleBuildError, promptReload } from "./lib/stale-build";
import { routeTree } from "./routeTree.gen";

function RouteError(props: ErrorComponentProps) {
  const stale = isStaleBuildError(props.error);
  useEffect(() => {
    if (stale) promptReload(String((props.error as { message?: string })?.message ?? ""));
  }, [stale]);
  // Blank only while the one automatic reload is still coming; after that the page says what failed.
  const reloading = stale && typeof window !== "undefined" && !autoReloadSpent(window.sessionStorage);
  return reloading ? null : <ErrorComponent {...props} />;
}

export function getRouter() {
  // Vite fires this when a lazy route chunk from an older build 404s.
  if (typeof window !== "undefined") window.addEventListener("vite:preloadError", (e) => promptReload(String((e as Event & { payload?: { message?: string } }).payload?.message ?? "")));
  const router = createRouter({
    routeTree,
    rewrite: { input: ({ url }) => toInternal(url), output: ({ url }) => toPublic(url) },
    scrollRestoration: true,
    // A link starts its loader on hover or touch; the data is reused for 30 s when the click follows.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
    defaultViewTransition: pageTransition(typeof window === "undefined" ? undefined : window.location.hostname),
    defaultErrorComponent: RouteError,
    defaultPendingMs: 300,
    defaultPendingMinMs: 400,
  });
  // Keep the page painted while a search or filter loads: a skeleton would drop the search box's focus.
  router.subscribe("onBeforeNavigate", ({ pathChanged, hrefChanged }) => {
    staffNavigating({ pathChanged, hrefChanged });
    router.options.defaultPendingMs = pathChanged ? 300 : Infinity;
  });
  return router;
}

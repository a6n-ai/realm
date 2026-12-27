import { ErrorState } from "@foundry/ui/admin/error-state";
import { keepPageOnFilter, navigationDefaults } from "@foundry/navigation/router";
import { createRouter, type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { errorText } from "./lib/error-copy";
import { pageTransition, toInternal, toPublic } from "./lib/hosts";
import { autoReloadSpent, isStaleBuildError, promptReload } from "./lib/stale-build";
import { routeTree } from "./routeTree.gen";

function RouteError(props: ErrorComponentProps) {
  const router = useRouter();
  const stale = isStaleBuildError(props.error);
  useEffect(() => {
    if (stale) promptReload(String((props.error as { message?: string })?.message ?? ""));
  }, [stale]);
  // Blank only while the one automatic reload is still coming; after that the page says what failed.
  const reloading = stale && typeof window !== "undefined" && !autoReloadSpent(window.sessionStorage);
  return reloading ? null : <ErrorState error={props.error} errorText={errorText} onRetry={() => void router.invalidate()} />;
}

export function getRouter() {
  // Vite fires this when a lazy route chunk from an older build 404s.
  if (typeof window !== "undefined") window.addEventListener("vite:preloadError", (e) => promptReload(String((e as Event & { payload?: { message?: string } }).payload?.message ?? "")));
  return keepPageOnFilter(
    createRouter({
      ...navigationDefaults,
      routeTree,
      rewrite: { input: ({ url }) => toInternal(url), output: ({ url }) => toPublic(url) },
      defaultViewTransition: pageTransition(typeof window === "undefined" ? undefined : window.location.hostname),
      defaultErrorComponent: RouteError,
    }),
  );
}

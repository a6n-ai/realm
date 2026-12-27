import { ErrorState } from "@foundry/ui/admin/error-state";
import { keepPageOnFilter, navigationDefaults } from "@foundry/navigation/router";
import { createRouter, type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { errorText } from "./lib/error-copy";
import { isStaleBuildError, promptReload } from "./lib/stale-build";
import { routeTree } from "./routeTree.gen";

function RouteError(props: ErrorComponentProps) {
  const router = useRouter();
  const stale = isStaleBuildError(props.error);
  useEffect(() => {
    if (stale) promptReload();
  }, [stale]);
  return stale ? null : <ErrorState error={props.error} errorText={errorText} onRetry={() => void router.invalidate()} />;
}

export function getRouter() {
  // Vite fires this when a lazy route chunk from an older build 404s.
  if (typeof window !== "undefined") window.addEventListener("vite:preloadError", promptReload);
  return keepPageOnFilter(createRouter({ ...navigationDefaults, routeTree, defaultErrorComponent: RouteError }));
}

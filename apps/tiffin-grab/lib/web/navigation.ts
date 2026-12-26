// Also what a shared package's `next/navigation` resolves to (vite/next-aliases.ts).
// Only the exports the app and @foundry packages import.
import { notFound as tanstackNotFound, redirect as tanstackRedirect, useParams as useRouteParams, useRouter as useTanstackRouter, useRouterState } from "@tanstack/react-router";
import { createServerOnlyFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { useMemo } from "react";
import { crossesHost, showSplash } from "@/components/cross-host-splash";
import { apexRedirects } from "@/lib/routing/apex";
import { isPortedPath } from "@/lib/routing/ported";
import { FORBIDDEN_MESSAGE } from "@/lib/web/rethrow";
import { parseSearch } from "@/src/search";

export { isForbiddenError, unstable_rethrow } from "@/lib/web/rethrow";

// A path the Next app serves is not a route here: leave the page with a full load instead of a client navigation.
const options = (url: string) => (isPortedPath(url) ? {} : { reloadDocument: true });

export function redirect(url: string): never {
  throw tanstackRedirect({ href: url, ...options(url) });
}

export function permanentRedirect(url: string): never {
  throw tanstackRedirect({ href: url, statusCode: 308, ...options(url) });
}

export function notFound(): never {
  throw tanstackNotFound();
}

const setForbiddenStatus = createServerOnlyFn(() => setResponseStatus(403));

/** Next's forbidden(): the response status is 403 and the root route renders the no-access page for the thrown error. */
export function forbidden(): never {
  setForbiddenStatus();
  throw new Error(FORBIDDEN_MESSAGE);
}

// The path this Worker can navigate to on the client, or null. A page the apex redirects to app. loads in full, as
// HostBoundary does for links. "?view=done" is the page we are on; the router needs it whole.
const local = (href: string) => {
  if (href.startsWith("?")) return `${window.location.pathname}${href}`;
  return isPortedPath(href) && !apexRedirects(href.split(/[?#]/)[0]!, window.location.hostname) ? href : null;
};

// transitionTypes is accepted for callers that pass it; view transitions are not wired here.
type NavigateOptions = { scroll?: boolean; transitionTypes?: string[] };

export function useRouter() {
  const router = useTanstackRouter();
  return useMemo(() => {
    const go = (href: string, replace: boolean, scroll?: boolean) => {
      const path = local(href);
      if (path === null) {
        // The splash sees link clicks by itself, but not a move made by code.
        const here = new URL(window.location.href);
        if (crossesHost(new URL(href, here), here)) showSplash();
        return replace ? window.location.replace(href) : window.location.assign(href);
      }
      if (scroll !== false) return replace ? router.history.replace(path) : router.history.push(path);
      // Only navigate() can keep the scroll position, and it takes the URL in pieces.
      const { pathname, search, hash } = new URL(path, "http://localhost");
      // Returned so a caller's transition (useListNav) stays pending, and its list dimmed, until the data is in.
      return router.navigate({ to: pathname, search: parseSearch(search), hash: hash.slice(1), replace, resetScroll: false });
    };
    return {
      push: (href: string, options?: NavigateOptions) => go(href, false, options?.scroll),
      replace: (href: string, options?: NavigateOptions) => go(href, true, options?.scroll),
      back: () => router.history.back(),
      forward: () => router.history.forward(),
      refresh: () => void router.invalidate(),
      prefetch: (_href: string) => undefined,
    };
  }, [router]);
}

export function usePathname(): string {
  return useRouterState({ select: (s) => s.location.pathname });
}

export function useSearchParams(): URLSearchParams {
  const search = useRouterState({ select: (s) => s.location.searchStr });
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function useParams<T extends Record<string, string | string[]> = Record<string, string>>(): T {
  return useRouteParams({ strict: false }) as unknown as T;
}

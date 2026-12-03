// Replaces `next/navigation` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
// Only what app/, components/, lib/ and the @foundry packages import: useRouter, useSearchParams, usePathname,
// useParams, redirect, permanentRedirect, notFound, forbidden, unstable_rethrow.
import { isNotFound, isRedirect, notFound as tanstackNotFound, redirect as tanstackRedirect, useParams as useRouteParams, useRouter as useTanstackRouter, useRouterState } from "@tanstack/react-router";
import { createServerOnlyFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { useMemo } from "react";
import { isPortedPath } from "@/lib/routing/ported";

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

const FORBIDDEN_MESSAGE = "NEXT_FORBIDDEN";
const setForbiddenStatus = createServerOnlyFn(() => setResponseStatus(403));

/** Next's forbidden(): the response status is 403 and the root route renders the no-access page for the thrown error. */
export function forbidden(): never {
  setForbiddenStatus();
  throw new Error(FORBIDDEN_MESSAGE);
}

/** True for the error forbidden() throws, also after a server function serialized it to a plain object. */
export function isForbiddenError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { message?: unknown }).message === FORBIDDEN_MESSAGE;
}

/** Next's unstable_rethrow: let control-flow errors through a catch block. */
export function unstable_rethrow(error: unknown): void {
  if (isRedirect(error) || isNotFound(error) || isForbiddenError(error)) throw error;
}

// The path this Worker can navigate to on the client, or null. "?view=done" is the page we are on; the router needs it whole.
const local = (href: string) => (href.startsWith("?") ? `${window.location.pathname}${href}` : isPortedPath(href) ? href : null);

export function useRouter() {
  const router = useTanstackRouter();
  return useMemo(
    () => ({
      push: (href: string) => (local(href) !== null ? router.history.push(local(href)!) : window.location.assign(href)),
      replace: (href: string) => (local(href) !== null ? router.history.replace(local(href)!) : window.location.replace(href)),
      back: () => router.history.back(),
      forward: () => router.history.forward(),
      refresh: () => void router.invalidate(),
      prefetch: (_href: string) => undefined,
    }),
    [router],
  );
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

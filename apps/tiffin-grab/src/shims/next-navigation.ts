// Replaces `next/navigation` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
// Only what app/, components/, lib/ and the @foundry packages import: useRouter, useSearchParams, usePathname,
// useParams, redirect, permanentRedirect, notFound, forbidden, unstable_rethrow.
import { isNotFound, isRedirect, notFound as tanstackNotFound, redirect as tanstackRedirect, useParams as useRouteParams, useRouter as useTanstackRouter, useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";

export function redirect(url: string): never {
  throw tanstackRedirect({ href: url });
}

export function permanentRedirect(url: string): never {
  throw tanstackRedirect({ href: url, statusCode: 308 });
}

export function notFound(): never {
  throw tanstackNotFound();
}

/** Next's forbidden(): the request ends with a 403. */
export function forbidden(): never {
  throw new Response(null, { status: 403 });
}

/** Next's unstable_rethrow: let control-flow errors through a catch block. */
export function unstable_rethrow(error: unknown): void {
  if (isRedirect(error) || isNotFound(error) || error instanceof Response) throw error;
}

export function useRouter() {
  const router = useTanstackRouter();
  return useMemo(
    () => ({
      push: (href: string) => router.history.push(href),
      replace: (href: string) => router.history.replace(href),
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

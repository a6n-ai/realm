import type { LinkProps, NavigationAdapter } from "@foundry/ui/navigation";
import { defaultParseSearch, Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";

// TanStack does not parse a query or hash inside `to`, so a path is taken apart. Anything else is not a route of this site.
function toRoute(href: string) {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const { pathname, search, hash } = new URL(href, "http://localhost");
  return { to: pathname, search: defaultParseSearch(search), hash: hash.slice(1) };
}

function AdapterLink({ href, prefetch, scroll, replace, ...rest }: LinkProps) {
  const route = toRoute(href);
  if (!route) return <a href={href} {...rest} />;
  return <Link {...rest} {...route} replace={replace} resetScroll={scroll !== false} preload={prefetch === false ? false : undefined} />;
}

function useAdapterRouter() {
  const router = useRouter();
  return useMemo(() => {
    const go = (href: string, replace: boolean, scroll?: boolean) => {
      const route = toRoute(href);
      if (!route) return replace ? window.location.replace(href) : window.location.assign(href);
      // Returned so a list stays dimmed until the data is in.
      return router.navigate({ ...route, replace, resetScroll: scroll !== false });
    };
    return {
      push: (href: string, options?: { scroll?: boolean }) => go(href, false, options?.scroll),
      replace: (href: string, options?: { scroll?: boolean }) => go(href, true, options?.scroll),
      back: () => router.history.back(),
      refresh: () => void router.invalidate(),
    };
  }, [router]);
}

function useAdapterSearchParams() {
  const search = useRouterState({ select: (s) => s.location.searchStr });
  return useMemo(() => new URLSearchParams(search), [search]);
}

export const tanstackNavigation: NavigationAdapter = {
  Link: AdapterLink,
  useRouter: useAdapterRouter,
  usePathname: () => useRouterState({ select: (s) => s.location.pathname }),
  useSearchParams: useAdapterSearchParams,
};

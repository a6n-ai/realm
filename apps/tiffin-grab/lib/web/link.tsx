// Also what a shared package's `next/link` resolves to (vite/next-aliases.ts).
// A path this Worker does not serve is a plain anchor, a full load
// that the front router sends to the Next app.
import { Link as TanstackLink, useRouter, useRouterState } from "@tanstack/react-router";
import { createContext, useContext, type AnchorHTMLAttributes, type Ref } from "react";
import { isAppPath } from "@/lib/routing/apex";
import { isPortedPath } from "@/lib/routing/ported";
import { parseSearch } from "@/src/search";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string | { pathname?: string; search?: string; hash?: string };
  prefetch?: boolean | null;
  replace?: boolean;
  scroll?: boolean;
  transitionTypes?: string[];
  ref?: Ref<HTMLAnchorElement>;
};

const LinkPath = createContext<string | null>(null);

/** Next's useLinkStatus, for the surrounding ported link. */
export function useLinkStatus(): { pending: boolean } {
  const path = useContext(LinkPath);
  // Only a ported link sets the path, and it has a router. Outside one there is nothing to wait for, with or without a router.
  // The branch cannot change while this component is mounted: its link stays above it.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const pending = path === null ? false : useRouterState({ select: (s) => s.status === "pending" && s.location.pathname === path });
  return { pending };
}

// A click into the other area is a full load (AreaBoundary), and a preload would pull its stylesheet into this one.
export function linkPreload(prefetch: boolean | null | undefined, to: string, from: string): false | undefined {
  return prefetch === false || isAppPath(to) !== isAppPath(from) ? false : undefined;
}

type PortedProps = Omit<Props, "href" | "transitionTypes"> & { url: string };

function PortedLink({ url, prefetch, replace, scroll, children, ...rest }: PortedProps) {
  // TanStack takes the pieces apart: a query inside `to` is not parsed.
  const { pathname, search, hash } = new URL(url, "http://localhost");
  const preload = useRouterState({ select: (s) => linkPreload(prefetch, pathname, s.location.pathname) });
  return (
    <TanstackLink to={pathname} search={parseSearch(search)} hash={hash.slice(1)} replace={replace} resetScroll={scroll !== false} preload={preload} {...rest}>
      <LinkPath.Provider value={pathname}>{children}</LinkPath.Provider>
    </TanstackLink>
  );
}

export default function Link({ href, prefetch, transitionTypes: _transitionTypes, replace, scroll, children, ...rest }: Props) {
  const url = typeof href === "string" ? href : `${href.pathname ?? ""}${href.search ?? ""}${href.hash ?? ""}`;
  // No router (a component rendered alone in a test): a plain anchor.
  const routed = !!useRouter({ warn: false });
  if (routed && url.startsWith("/") && isPortedPath(url)) {
    return (
      <PortedLink url={url} prefetch={prefetch} replace={replace} scroll={scroll} {...rest}>
        {children}
      </PortedLink>
    );
  }
  return (
    <a href={url} {...rest}>
      {children}
    </a>
  );
}

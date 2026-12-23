// Also what a shared package's `next/link` resolves to (vite/next-aliases.ts).
// Anything that is not a path of this site (another origin, mailto:, a bare #hash) is a plain anchor.
import { Link as TanstackLink, useRouter, useRouterState } from "@tanstack/react-router";
import { createContext, useContext, type AnchorHTMLAttributes, type Ref } from "react";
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

/** Next's useLinkStatus, for the surrounding routed link. */
export function useLinkStatus(): { pending: boolean } {
  const path = useContext(LinkPath);
  // Only a routed link sets the path, and it has a router. Outside one there is nothing to wait for, with or without a router.
  // The branch cannot change while this component is mounted: its link stays above it.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const pending = path === null ? false : useRouterState({ select: (s) => s.status === "pending" && s.location.pathname === path });
  return { pending };
}

type RoutedProps = Omit<Props, "href" | "transitionTypes"> & { url: string };

function RoutedLink({ url, prefetch, replace, scroll, children, ...rest }: RoutedProps) {
  // TanStack takes the pieces apart: a query inside `to` is not parsed.
  const { pathname, search, hash } = new URL(url, "http://localhost");
  return (
    <TanstackLink to={pathname} search={parseSearch(search)} hash={hash.slice(1)} replace={replace} resetScroll={scroll !== false} preload={prefetch === false ? false : undefined} {...rest}>
      <LinkPath.Provider value={pathname}>{children}</LinkPath.Provider>
    </TanstackLink>
  );
}

export default function Link({ href, prefetch, transitionTypes: _transitionTypes, replace, scroll, children, ...rest }: Props) {
  const url = typeof href === "string" ? href : `${href.pathname ?? ""}${href.search ?? ""}${href.hash ?? ""}`;
  // No router (a component rendered alone in a test): a plain anchor.
  const routed = !!useRouter({ warn: false });
  if (routed && url.startsWith("/") && !url.startsWith("//")) {
    return (
      <RoutedLink url={url} prefetch={prefetch} replace={replace} scroll={scroll} {...rest}>
        {children}
      </RoutedLink>
    );
  }
  return (
    <a href={url} {...rest}>
      {children}
    </a>
  );
}

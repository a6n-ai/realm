// TanStack alias for `next/link` (vite.config.mts). A path this Worker does not serve is a plain anchor, a full load
// that the front router sends to the Next app.
import { Link as TanstackLink, useRouterState } from "@tanstack/react-router";
import { createContext, useContext, type AnchorHTMLAttributes } from "react";
import { isPortedPath } from "@/lib/routing/ported";
import { parseSearch } from "../search";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string | { pathname?: string; search?: string; hash?: string };
  prefetch?: boolean | null;
  replace?: boolean;
  scroll?: boolean;
  transitionTypes?: string[];
};

const LinkPath = createContext<string | null>(null);

/** Next's useLinkStatus, for the surrounding ported link. */
export function useLinkStatus(): { pending: boolean } {
  const path = useContext(LinkPath);
  const pending = useRouterState({ select: (s) => path !== null && s.status === "pending" && s.location.pathname === path });
  return { pending };
}

export default function Link({ href, prefetch: _prefetch, transitionTypes: _transitionTypes, replace, scroll, children, ...rest }: Props) {
  const url = typeof href === "string" ? href : `${href.pathname ?? ""}${href.search ?? ""}${href.hash ?? ""}`;
  if (url.startsWith("/") && isPortedPath(url)) {
    // TanStack takes the pieces apart: a query inside `to` is not parsed.
    const { pathname, search, hash } = new URL(url, "http://localhost");
    return (
      <TanstackLink to={pathname} search={parseSearch(search)} hash={hash.slice(1)} replace={replace} resetScroll={scroll !== false} {...rest}>
        <LinkPath.Provider value={pathname}>{children}</LinkPath.Provider>
      </TanstackLink>
    );
  }
  return (
    <a href={url} {...rest}>
      {children}
    </a>
  );
}

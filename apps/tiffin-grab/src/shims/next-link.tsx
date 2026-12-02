// Replaces `next/link` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
// A path this Worker serves navigates on the client; any other path is a plain anchor, a full page load that the front
// router sends to the Next app.
import { Link as TanstackLink } from "@tanstack/react-router";
import type { AnchorHTMLAttributes } from "react";
import { isPortedPath } from "@/lib/routing/ported";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string | { pathname?: string; search?: string; hash?: string };
  prefetch?: boolean | null;
  replace?: boolean;
  scroll?: boolean;
};

export default function Link({ href, prefetch: _prefetch, replace, scroll: _scroll, children, ...rest }: Props) {
  const url = typeof href === "string" ? href : `${href.pathname ?? ""}${href.search ?? ""}${href.hash ?? ""}`;
  if (url.startsWith("/") && isPortedPath(url)) {
    return (
      <TanstackLink to={url} replace={replace} {...rest}>
        {children}
      </TanstackLink>
    );
  }
  return (
    <a href={url} {...rest}>
      {children}
    </a>
  );
}

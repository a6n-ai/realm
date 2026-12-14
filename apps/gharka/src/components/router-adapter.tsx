import type { ConsoleRouter } from "@foundry/ui/admin/router";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";

// Paths here are the internal route paths (/app/...); the router rewrite turns them into the app host's URLs.
export const tanstackConsoleRouter: ConsoleRouter = {
  // Console owns aria-current. TanStack sets aria-current="page" (and class "active") on every active link, and
  // by default "active" is fuzzy, so a parent nav item would read as current on its child pages. Exact matching
  // limits TanStack's marker to a link to this very URL, where it agrees with console; empty activeProps drops the class.
  Link: ({ to, search, replace, ref, ...rest }) => (
    <Link ref={ref} to={to as never} search={search as never} replace={replace} activeOptions={{ exact: true }} activeProps={{}} {...rest} />
  ),
  useSearch: () => useSearch({ strict: false }) as Record<string, unknown>,
  // The page on screen, not the one still loading: layouts pad and title by path, so the pending
  // location would restyle the old page. An index match ends in "/", which callers do not expect.
  usePathname: () => useRouterState({ select: (s) => (s.matches.at(-1)?.pathname ?? s.location.pathname).replace(/(.)\/$/, "$1") }),
  useNavigate: () => {
    const navigate = useNavigate();
    // A replace is a search or filter change: keep the scroll, or typing in a list below a card jumps to the top.
    return ({ to, search, replace }) => void navigate({ to: to ?? ".", search: search as never, replace, resetScroll: !replace });
  },
};

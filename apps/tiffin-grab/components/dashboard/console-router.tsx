"use client";

import { useEffect, type ReactNode } from "react";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { ConsoleRouterProvider, type ConsoleRouter } from "@foundry/ui/admin/router";

export const tiffinConsoleRouter: ConsoleRouter = {
  // Foundry owns aria-current; exact matching keeps TanStack's own marker off parent links.
  Link: ({ to, search, replace, ref, ...rest }) => (
    <Link ref={ref} to={to as never} search={search as never} replace={replace} resetScroll={!replace} preload={false} activeOptions={{ exact: true }} activeProps={{}} {...rest} />
  ),
  useSearch: () => useSearch({ strict: false }) as Record<string, unknown>,
  usePathname: () => useRouterState({ select: (s) => (s.matches.at(-1)?.pathname ?? s.location.pathname).replace(/(.)\/$/, "$1") }),
  useNavigate: () => {
    const navigate = useNavigate();
    return ({ to, search, replace }) => void navigate({ to: to ?? ".", search: search as never, replace, resetScroll: !replace });
  },
};

/** A screen drawn with Foundry admin UI. Dialogs and menus are drawn on <body>, so it takes the admin class while open. */
export function AdminScreen({ children }: { children: ReactNode }) {
  useEffect(() => {
    const had = document.body.classList.contains("admin-ui");
    document.body.classList.add("admin-ui");
    return () => {
      if (!had) document.body.classList.remove("admin-ui");
    };
  }, []);
  return (
    <ConsoleRouterProvider router={tiffinConsoleRouter}>
      <div data-admin-screen className="grid grid-cols-1 gap-6">
        {children}
      </div>
    </ConsoleRouterProvider>
  );
}

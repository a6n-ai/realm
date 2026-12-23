import { createFileRoute, Outlet } from "@tanstack/react-router";
import { FunnelLayoutView } from "@/components/checkout/funnel-layout-view";
import { loadFunnelShell } from "../lib/funnel-pages.fns";

export const Route = createFileRoute("/_funnel")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ mode: search.mode }),
  // The server function's own address is not the page's.
  loader: ({ deps, location }) => loadFunnelShell({ data: { route: location.pathname, mode: deps.mode } }),
  component: function Funnel() {
    return (
      <FunnelLayoutView {...Route.useLoaderData()}>
        <Outlet />
      </FunnelLayoutView>
    );
  },
});

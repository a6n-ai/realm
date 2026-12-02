import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DashboardShell } from "../../components/dashboard-shell";
import { loadShellSettings } from "../../lib/shell.fns";

// Skeleton shell: providers only. The real dashboard layout (sidebar, access provider, header) is ported with the
// dashboard phase. Each page still checks its own permission; this layout is not a guard.
export const Route = createFileRoute("/dashboard")({
  loader: () => loadShellSettings(),
  component: function DashboardLayout() {
    const { timezone, currency } = Route.useLoaderData();
    return (
      <DashboardShell timezone={timezone} currency={currency}>
        <Outlet />
      </DashboardShell>
    );
  },
});

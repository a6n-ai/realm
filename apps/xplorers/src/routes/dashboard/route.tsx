import { createFileRoute, Outlet } from "@tanstack/react-router";
import { CompassIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { DashboardShellView } from "@/components/dashboard/dashboard-shell-view";
import { checkStaffGate, loadDashboardContext } from "../../lib/dashboard-layout.fns";

export const Route = createFileRoute("/dashboard")({
  // Sequential, unlike loaders: a customer is redirected before a page's loader can refuse them. A hover skips the gate;
  // the visit runs it, and each page's server functions refuse on their own.
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkStaffGate();
  },
  loader: () => loadDashboardContext(),
  pendingComponent: () => <LoadingView icon={CompassIcon} title="Dashboard" layout="list" stats={4} columns={5} />,
  component: function Dashboard() {
    return (
      <DashboardShellView shell={Route.useLoaderData()}>
        <Outlet />
      </DashboardShellView>
    );
  },
});

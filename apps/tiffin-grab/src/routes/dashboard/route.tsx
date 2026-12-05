import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DashboardLayout } from "../../components/dashboard-layout";
import { checkStaffGate, loadDashboardContext } from "../../lib/dashboard-layout.fns";

// The dashboard layout. Its loader gates the session; each page still checks its own permission.
export const Route = createFileRoute("/dashboard")({
  // Sequential, unlike loaders: a customer is redirected before the page's own loader can refuse them.
  beforeLoad: async () => void (await checkStaffGate()),
  loader: () => loadDashboardContext(),
  component: function Dashboard() {
    return (
      <DashboardLayout context={Route.useLoaderData()}>
        <Outlet />
      </DashboardLayout>
    );
  },
});

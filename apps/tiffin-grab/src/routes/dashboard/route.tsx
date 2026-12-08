import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DashboardLayout } from "../../components/dashboard-layout";
import { checkStaffGate, loadDashboardContext } from "../../lib/dashboard-layout.fns";

// How long moving between dashboard pages trusts the gate and the layout's data it already has.
const FRESH_MS = 30_000;
// A page load in the dashboard was gated by the server just before this module ran.
let gatedAt = typeof window === "undefined" ? 0 : Date.now();

// The dashboard layout. Its loader gates the session; each page still checks its own permission.
export const Route = createFileRoute("/dashboard")({
  staleTime: FRESH_MS,
  // Sequential, unlike loaders: a customer is redirected before the page's own loader can refuse them.
  // The browser skips the call while the last one is fresh; the server (a page load) never does, and a page's own
  // server functions refuse a signed-out visitor either way.
  beforeLoad: async ({ cause }) => {
    if (cause !== "enter" && typeof window !== "undefined" && Date.now() - gatedAt < FRESH_MS) return;
    await checkStaffGate();
    gatedAt = Date.now();
  },
  loader: () => loadDashboardContext(),
  component: function Dashboard() {
    return (
      <DashboardLayout context={Route.useLoaderData()}>
        <Outlet />
      </DashboardLayout>
    );
  },
});

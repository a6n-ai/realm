import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DashboardLayout } from "../../components/dashboard-layout";
import { checkStaffGate, loadDashboardContext } from "../../lib/dashboard-layout.fns";

const FRESH_MS = 30_000;
// A page load in the dashboard was gated by the server just before this module ran.
let gatedAt = typeof window === "undefined" ? 0 : Date.now();

export const Route = createFileRoute("/dashboard")({
  staleTime: FRESH_MS,
  // Sequential, unlike loaders: a customer is redirected before the page's loader can refuse them. The browser skips
  // the call on a hover and while fresh; each page's server functions still refuse a signed-out visitor.
  beforeLoad: async ({ cause, preload }) => {
    if (preload) return;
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

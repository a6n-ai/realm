import { createFileRoute } from "@tanstack/react-router";
import { HomeView } from "@/app/(dashboard)/dashboard/home-view";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { loadDashboardHome } from "../../lib/dashboard.fns";

export const Route = createFileRoute("/dashboard/")({
  loader: () => loadDashboardHome(),
  pendingComponent: LoadingView,
  component: function DashboardHome() {
    return <HomeView {...Route.useLoaderData()} />;
  },
});

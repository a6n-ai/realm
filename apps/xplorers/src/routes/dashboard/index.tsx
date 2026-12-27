import { createFileRoute } from "@tanstack/react-router";
import { CompassIcon } from "lucide-react";
import { HomeView } from "@/app/(dashboard)/dashboard/home-view";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { loadDashboardHome } from "../../lib/dashboard.fns";

export const Route = createFileRoute("/dashboard/")({
  loader: () => loadDashboardHome(),
  pendingComponent: () => <LoadingView icon={CompassIcon} title="Dashboard" layout="list" stats={4} columns={5} />,
  component: function DashboardHome() {
    return <HomeView {...Route.useLoaderData()} />;
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { UserIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { AccountView } from "@/app/(dashboard)/dashboard/account/account-view";
import { loadDashboardAccount } from "../../lib/dashboard.fns";

export const Route = createFileRoute("/dashboard/account")({
  loader: () => loadDashboardAccount(),
  pendingComponent: () => <LoadingView icon={UserIcon} title="Account" subtitle="Your profile and password." layout="form" />,
  component: function DashboardAccount() {
    return <AccountView {...Route.useLoaderData()} />;
  },
});

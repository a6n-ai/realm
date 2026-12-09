import { createFileRoute } from "@tanstack/react-router";
import { AccountSkeleton, AccountView } from "@/app/(dashboard)/dashboard/account/account-view";
import { loadDashboardAccount } from "../../lib/dashboard.fns";

export const Route = createFileRoute("/dashboard/account")({
  loader: () => loadDashboardAccount(),
  pendingComponent: AccountSkeleton,
  component: function DashboardAccount() {
    return <AccountView {...Route.useLoaderData()} />;
  },
});

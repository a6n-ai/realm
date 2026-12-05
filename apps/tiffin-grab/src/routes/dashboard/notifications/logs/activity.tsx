import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/logs/activity/loading";
import { ActivityCard } from "@/app/(dashboard)/dashboard/notifications/logs/log-cards";
import { CustomerLogsTable } from "@/app/(dashboard)/dashboard/settings/logs/customers/customer-logs-table";
import { NoAccessNote } from "@/components/auth/no-access-note";
import { loadActivityLog } from "../../../../lib/notifications.fns";

export const Route = createFileRoute("/dashboard/notifications/logs/activity")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadActivityLog({ data: deps.query }),
  pendingComponent: Loading,
  component: function ActivityLogPage() {
    const data = Route.useLoaderData();
    return <ActivityCard>{data ? <CustomerLogsTable {...data} hideDate /> : <NoAccessNote />}</ActivityCard>;
  },
});

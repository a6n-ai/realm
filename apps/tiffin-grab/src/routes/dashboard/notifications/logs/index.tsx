import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/logs/(index)/loading";
import { SendsCard } from "@/app/(dashboard)/dashboard/notifications/logs/log-cards";
import { LogsTable } from "@/app/(dashboard)/dashboard/notifications/logs/logs-table";
import { LOGS_SPEC } from "@/lib/notifications/list-specs";
import { loadSendLogs } from "../../../../lib/notifications.fns";

export const Route = createFileRoute("/dashboard/notifications/logs/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadSendLogs({ data: deps.query }),
  pendingComponent: Loading,
  component: function SendLogsPage() {
    const { rows, sort, total, page, size } = Route.useLoaderData();
    return (
      <SendsCard>
        <LogsTable spec={LOGS_SPEC} rows={rows} sort={sort} total={total} page={page} size={size} />
      </SendsCard>
    );
  },
});

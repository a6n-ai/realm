import { PageLoading } from "@foundry/navigation/page-loading";
import { createFileRoute } from "@tanstack/react-router";
import { LogsTable } from "@/app/(dashboard)/dashboard/settings/logs/logs-table";
import { SectionCard } from "@/components/ds";
import { loadActivityLog } from "../../../../lib/settings-logs.fns";

export const Route = createFileRoute("/dashboard/settings/logs/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadActivityLog({ data: deps.search }),
  pendingComponent: () => <PageLoading layout="list" toolbar columns={5} />,
  component: function Activity() {
    return (
      <SectionCard title="Activity">
        <LogsTable {...Route.useLoaderData()} />
      </SectionCard>
    );
  },
});

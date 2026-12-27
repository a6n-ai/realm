import { PageLoading } from "@foundry/navigation/page-loading";
import { createFileRoute } from "@tanstack/react-router";
import { CustomerLogsTable } from "@/app/(dashboard)/dashboard/settings/logs/customers/customer-logs-table";
import { SectionCard } from "@/components/ds";
import { loadCustomerLog } from "../../../../lib/settings-logs.fns";

export const Route = createFileRoute("/dashboard/settings/logs/customers")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadCustomerLog({ data: deps.search }),
  pendingComponent: () => <PageLoading layout="list" toolbar columns={5} />,
  component: function CustomerLogs() {
    const data = Route.useLoaderData();
    // Duplicates components/auth/can.tsx's note: that file holds the server-side check, so it can't be imported here.
    if (!data) return <p className="text-muted-foreground text-xs">You don&apos;t have access to this section.</p>;
    return (
      <SectionCard title="Customer activity" subtitle="Address changes, meal picks, holds, reschedules, and other saved customer actions — by the customer, admin, or system.">
        <CustomerLogsTable {...data} />
      </SectionCard>
    );
  },
});

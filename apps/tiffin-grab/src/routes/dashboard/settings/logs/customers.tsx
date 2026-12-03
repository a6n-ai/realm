import { createFileRoute } from "@tanstack/react-router";
import { CustomerLogsTable } from "@/app/(dashboard)/dashboard/settings/logs/customers/customer-logs-table";
import { SectionCard } from "@/components/ds";
import { loadCustomerLog } from "../../../../lib/settings-logs.fns";

export const Route = createFileRoute("/dashboard/settings/logs/customers")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadCustomerLog({ data: deps.search }),
  component: function CustomerLogs() {
    const data = Route.useLoaderData();
    // The same note as components/auth/can.tsx, which cannot be imported here: that file also holds the server-side check.
    if (!data) return <p className="text-muted-foreground text-xs">You don&apos;t have access to this section.</p>;
    return (
      <SectionCard title="Customer activity" subtitle="Address changes, meal picks, holds, reschedules, and other saved customer actions — by the customer, admin, or system.">
        <CustomerLogsTable {...data} />
      </SectionCard>
    );
  },
});

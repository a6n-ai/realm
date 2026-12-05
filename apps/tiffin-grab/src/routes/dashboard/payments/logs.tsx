import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/payments/logs/loading";
import { LogsTable } from "@/app/(dashboard)/dashboard/payments/logs/logs-table";
import { SectionCard } from "@/components/ds";
import { PaymentsTop } from "../../../components/payments-top";
import { loadProviderLogs } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/logs")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadProviderLogs({ data: deps.query }),
  pendingComponent: Loading,
  component: function ProviderLogs() {
    const { cards, ...table } = Route.useLoaderData();
    return (
      <>
        <PaymentsTop cards={cards} />
        <SectionCard title="Provider logs">
          <LogsTable {...table} />
        </SectionCard>
      </>
    );
  },
});

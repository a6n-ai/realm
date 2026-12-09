import { createFileRoute } from "@tanstack/react-router";
import { SectionCard } from "@foundry/design-system";
import { LedgerTableSkeleton } from "@/app/(dashboard)/dashboard/payments/ledger/ledger-table";
import { LedgerView } from "@/app/(dashboard)/dashboard/payments/ledger/ledger-view";
import { listSearch } from "@/lib/list-search";
import { loadPaymentsLedger } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/ledger")({
  validateSearch: listSearch("type", "direction"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadPaymentsLedger({ data: deps }),
  pendingComponent: () => (
    <SectionCard title="Ledger" subtitle="Append-only money entries. Totals follow the filters.">
      <LedgerTableSkeleton />
    </SectionCard>
  ),
  component: function PaymentsLedgerPage() {
    return <LedgerView {...Route.useLoaderData()} />;
  },
});

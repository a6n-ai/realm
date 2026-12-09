import { createFileRoute } from "@tanstack/react-router";
import { SectionCard } from "@foundry/design-system";
import { PaymentsTableSkeleton } from "@/app/(dashboard)/dashboard/payments/payments-table";
import { PendingPaymentsView } from "@/app/(dashboard)/dashboard/payments/requests/pending-payments-view";
import { listSearch } from "@/lib/list-search";
import { loadPendingPayments } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/requests")({
  validateSearch: listSearch("method"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadPendingPayments({ data: deps }),
  pendingComponent: () => (
    <SectionCard title="Pending verification">
      <PaymentsTableSkeleton />
    </SectionCard>
  ),
  component: function PendingPaymentsPage() {
    return <PendingPaymentsView {...Route.useLoaderData()} />;
  },
});

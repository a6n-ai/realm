import { createFileRoute } from "@tanstack/react-router";
import { SectionCard } from "@foundry/design-system";
import { Skeleton } from "@foundry/ui/skeleton";
import { AllPaymentsView } from "@/app/(dashboard)/dashboard/payments/all/all-payments-view";
import { PaymentsTableSkeleton } from "@/app/(dashboard)/dashboard/payments/payments-table";
import { listSearch } from "@/lib/list-search";
import { loadAllPayments } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/all")({
  validateSearch: listSearch("status", "method"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadAllPayments({ data: deps }),
  pendingComponent: () => (
    <div className="grid gap-6">
      <Skeleton className="h-24 w-full" />
      <SectionCard title="All payments">
        <PaymentsTableSkeleton />
      </SectionCard>
    </div>
  ),
  component: function AllPaymentsPage() {
    return <AllPaymentsView {...Route.useLoaderData()} />;
  },
});

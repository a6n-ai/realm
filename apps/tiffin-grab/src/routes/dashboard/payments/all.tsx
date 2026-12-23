import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/payments/all/loading";
import { PaymentsTable } from "@/app/(dashboard)/dashboard/payments/payments-table";
import { SectionCard } from "@/components/ds";
import { PaymentsTop } from "../../../components/payments-top";
import { loadAllPayments } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/all")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: ({ deps }) => loadAllPayments({ data: deps.query }),
  pendingComponent: Loading,
  component: function AllPayments() {
    const { cards, ...table } = Route.useLoaderData();
    return (
      <>
        <PaymentsTop cards={cards} />
        <SectionCard title="All payments">
          <PaymentsTable {...table} />
        </SectionCard>
      </>
    );
  },
});

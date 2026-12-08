import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/payments/requests/loading";
import { RequestsTable } from "@/app/(dashboard)/dashboard/payments/requests/requests-table";
import { MarkSectionRead } from "@/components/dashboard/mark-section-read";
import { SectionCard } from "@/components/ds";
import { PaymentsTop } from "../../../components/payments-top";
import { loadPaymentRequests } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/requests")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: ({ deps }) => loadPaymentRequests({ data: deps.query }),
  pendingComponent: Loading,
  component: function PaymentRequests() {
    const { cards, ...table } = Route.useLoaderData();
    return (
      <>
        <PaymentsTop cards={cards} />
        <SectionCard title="E-transfers">
          <MarkSectionRead section="payments" />
          <RequestsTable {...table} />
        </SectionCard>
      </>
    );
  },
});

import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/payments/ledger/loading";
import { MoneyLedgerTable } from "@/app/(dashboard)/dashboard/payments/ledger/money-ledger-table";
import { SectionCard } from "@/components/ds";
import { PaymentsTop } from "../../../components/payments-top";
import { loadLedger } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/ledger")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadLedger({ data: deps.query }),
  pendingComponent: Loading,
  component: function MoneyLedger() {
    const { cards, ...table } = Route.useLoaderData();
    return (
      <>
        <PaymentsTop cards={cards} />
        <SectionCard title="Ledger">
          <MoneyLedgerTable {...table} />
        </SectionCard>
      </>
    );
  },
});

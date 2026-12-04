import { createFileRoute } from "@tanstack/react-router";
import { CustomerWalletCardsView, CustomerWalletLedger, CustomerWalletTableView } from "@/app/(dashboard)/dashboard/customers/[id]/tab-views";
import Loading from "@/app/(dashboard)/dashboard/customers/[id]/wallet/loading";
import { loadCustomerWalletTab } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id/wallet")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps }) => loadCustomerWalletTab({ data: { id: params.id, search: deps.search } }),
  pendingComponent: Loading,
  component: function Wallet() {
    const { cards, ledger } = Route.useLoaderData();
    return (
      <div className="flex flex-col gap-6">
        {cards && <CustomerWalletCardsView cards={cards} />}
        {ledger && (
          <CustomerWalletLedger>
            <CustomerWalletTableView data={ledger} />
          </CustomerWalletLedger>
        )}
      </div>
    );
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { WalletLedgerTableSkeleton } from "@foundry/crm";
import { WalletLedgerView } from "@/app/(dashboard)/dashboard/wallet/ledger/wallet-ledger-view";
import { listSearch } from "@/lib/list-search";
import { loadWalletLedger } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/ledger")({
  validateSearch: listSearch(),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadWalletLedger({ data: deps }),
  pendingComponent: () => <WalletLedgerTableSkeleton orderColumnLabel="Booking" />,
  component: function WalletLedgerPage() {
    return <WalletLedgerView {...Route.useLoaderData()} />;
  },
});

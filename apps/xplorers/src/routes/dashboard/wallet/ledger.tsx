import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@foundry/navigation/page-loading";
import { WalletLedgerView } from "@/app/(dashboard)/dashboard/wallet/ledger/wallet-ledger-view";
import { listSearch } from "@/lib/list-search";
import { loadWalletLedger } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/ledger")({
  validateSearch: listSearch(),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadWalletLedger({ data: deps }),
  pendingComponent: () => <PageLoading layout="list" toolbar columns={5} />,
  component: function WalletLedgerPage() {
    return <WalletLedgerView {...Route.useLoaderData()} />;
  },
});

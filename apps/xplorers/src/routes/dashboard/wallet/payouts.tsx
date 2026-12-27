import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@foundry/navigation/page-loading";
import { PayoutsView } from "@/app/(dashboard)/dashboard/wallet/payouts/payouts-view";
import { loadWalletPayouts } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/payouts")({
  loader: () => loadWalletPayouts(),
  pendingComponent: () => <PageLoading layout="list" columns={4} />,
  component: function WalletPayoutsPage() {
    return <PayoutsView {...Route.useLoaderData()} />;
  },
});

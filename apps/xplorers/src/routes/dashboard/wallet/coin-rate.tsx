import { createFileRoute } from "@tanstack/react-router";
import { SkeletonTable } from "@foundry/design-system";
import { CoinRateView } from "@/app/(dashboard)/dashboard/wallet/coin-rate/coin-rate-view";
import { loadWalletCoinRate } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/coin-rate")({
  loader: () => loadWalletCoinRate(),
  pendingComponent: () => <SkeletonTable columns={2} />,
  component: function WalletCoinRatePage() {
    return <CoinRateView {...Route.useLoaderData()} />;
  },
});

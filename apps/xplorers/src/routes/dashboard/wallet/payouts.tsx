import { createFileRoute } from "@tanstack/react-router";
import { SkeletonTable } from "@foundry/design-system";
import { PayoutsView } from "@/app/(dashboard)/dashboard/wallet/payouts/payouts-view";
import { loadWalletPayouts } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet/payouts")({
  loader: () => loadWalletPayouts(),
  pendingComponent: () => <SkeletonTable columns={4} />,
  component: function WalletPayoutsPage() {
    return <PayoutsView {...Route.useLoaderData()} />;
  },
});

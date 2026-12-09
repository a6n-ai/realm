import { createFileRoute, Outlet } from "@tanstack/react-router";
import { WalletLayoutView } from "@/app/(dashboard)/dashboard/wallet/wallet-layout-view";
import { checkWalletAccess } from "../../../lib/wallet.fns";

export const Route = createFileRoute("/dashboard/wallet")({
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkWalletAccess();
  },
  component: function Wallet() {
    return (
      <WalletLayoutView>
        <Outlet />
      </WalletLayoutView>
    );
  },
});

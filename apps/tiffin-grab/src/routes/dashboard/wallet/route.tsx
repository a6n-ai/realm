import { createFileRoute, Outlet } from "@tanstack/react-router";
import { CoinsIcon } from "lucide-react";
import { WalletTabs } from "@/app/(dashboard)/dashboard/wallet/wallet-tabs";
import { PageHeader, PageShell } from "@/components/ds";

// No guard here: each page's loader checks wallet:read.
export const Route = createFileRoute("/dashboard/wallet")({
  component: function Wallet() {
    return (
      <PageShell>
        <PageHeader icon={CoinsIcon} title="Wallet" />
        <WalletTabs />
        <div className="min-w-0">
          <Outlet />
        </div>
      </PageShell>
    );
  },
});

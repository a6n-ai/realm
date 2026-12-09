import type { ReactNode } from "react";
import { WalletIcon } from "lucide-react";
import { PageHeader, PageShell } from "@foundry/design-system";
import { WalletTabs } from "./wallet-tabs";

export function WalletLayoutView({ children }: { children: ReactNode }) {
  return (
    <PageShell>
      <PageHeader icon={WalletIcon} title="Wallet" subtitle="Coins customers earn and spend on bookings." />
      <WalletTabs />
      <div className="min-w-0">{children}</div>
    </PageShell>
  );
}

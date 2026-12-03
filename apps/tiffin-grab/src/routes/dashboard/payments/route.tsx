import { createFileRoute, Outlet } from "@tanstack/react-router";
import { WalletCardsIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";

// Frame only: each page's loader checks finance:manage, as the Next layout did.
export const Route = createFileRoute("/dashboard/payments")({
  component: function Payments() {
    return (
      <PageShell>
        <PageHeader icon={WalletCardsIcon} title="Payments" subtitle="Money in, by provider. E-transfers stay on hold until you approve them." />
        <Outlet />
      </PageShell>
    );
  },
});

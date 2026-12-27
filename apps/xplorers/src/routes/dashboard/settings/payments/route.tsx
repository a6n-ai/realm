import { PageLoading } from "@foundry/navigation/page-loading";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "@foundry/design-system";
import { BanknoteIcon } from "lucide-react";
import { PaymentsSettingsLayoutView } from "@/app/(dashboard)/dashboard/settings/payments/payments-settings-layout-view";
import { checkPaymentsSettingsAccess, loadPaymentsSettingsShell } from "../../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/payments")({
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkPaymentsSettingsAccess();
  },
  loader: () => loadPaymentsSettingsShell(),
  pendingComponent: () => (
    <PageLoading header={<PageHeader icon={BanknoteIcon} title="Payment" subtitle="How families pay for bookings." />} layout="form" />
  ),
  component: function PaymentsSettings() {
    return (
      <PaymentsSettingsLayoutView {...Route.useLoaderData()}>
        <Outlet />
      </PaymentsSettingsLayoutView>
    );
  },
});

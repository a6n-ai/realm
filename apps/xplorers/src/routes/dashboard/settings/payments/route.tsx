import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PaymentsSettingsLayoutView } from "@/app/(dashboard)/dashboard/settings/payments/payments-settings-layout-view";
import { checkPaymentsSettingsAccess, loadPaymentsSettingsShell } from "../../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/payments")({
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkPaymentsSettingsAccess();
  },
  loader: () => loadPaymentsSettingsShell(),
  component: function PaymentsSettings() {
    return (
      <PaymentsSettingsLayoutView {...Route.useLoaderData()}>
        <Outlet />
      </PaymentsSettingsLayoutView>
    );
  },
});

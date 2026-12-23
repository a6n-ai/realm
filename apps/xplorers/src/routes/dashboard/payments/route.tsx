import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PaymentsLayoutView } from "@/app/(dashboard)/dashboard/payments/payments-layout-view";
import { checkPaymentsAccess } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments")({
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkPaymentsAccess();
  },
  component: function Payments() {
    return (
      <PaymentsLayoutView>
        <Outlet />
      </PaymentsLayoutView>
    );
  },
});

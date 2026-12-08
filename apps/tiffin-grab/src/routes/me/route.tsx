import { createFileRoute, Outlet } from "@tanstack/react-router";
import { OrbLoading } from "@/components/customer/orb-loading";
import { ReviewNudgeView } from "@/components/customer/review-nudge-view";
import { CustomerLayoutView } from "@/components/customer/shell/customer-layout-view";
import { checkCustomerGate, loadCustomerShell } from "../../lib/customer-shell.fns";

// The customer layout, as app/(customer)/layout.tsx has it.
export const Route = createFileRoute("/me")({
  beforeLoad: async () => void (await checkCustomerGate()),
  loader: ({ location }) => loadCustomerShell({ data: location.pathname }),
  // The customer app waits on the thinking orb, not a skeleton.
  pendingComponent: OrbLoading,
  component: function Customer() {
    const { shell, reviewUrl } = Route.useLoaderData();
    return (
      <CustomerLayoutView data={shell} review={<ReviewNudgeView reviewUrl={reviewUrl} />}>
        <Outlet />
      </CustomerLayoutView>
    );
  },
});

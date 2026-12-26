import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageLoading } from "@/components/customer/page-loading";
import { ReviewNudgeView } from "@/components/customer/review-nudge-view";
import { CustomerLayoutView } from "@/components/customer/shell/customer-layout-view";
import { checkCustomerGate, loadCustomerShell } from "../../lib/customer-shell.fns";

export const Route = createFileRoute("/me")({
  // A hover skips the gate: the visit runs it, and each page's server functions refuse on their own.
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkCustomerGate();
  },
  loader: ({ location }) => loadCustomerShell({ data: location.pathname }),
  pendingComponent: PageLoading,
  component: function Customer() {
    const { shell, reviewUrl } = Route.useLoaderData();
    return (
      <CustomerLayoutView data={shell} review={<ReviewNudgeView reviewUrl={reviewUrl} />}>
        <Outlet />
      </CustomerLayoutView>
    );
  },
});

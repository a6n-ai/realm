import { RoutedTabNav } from "@foundry/design-system";
import { PageLoading } from "@foundry/navigation/page-loading";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ScrollTextIcon } from "lucide-react";
import { PageHeader } from "@/components/ds";
import { loadLogsTabs } from "../../../../lib/settings-logs.fns";

const HEADER = <PageHeader icon={ScrollTextIcon} title="Logs" subtitle="Saved customer and staff activity — who changed what, and when." />;

export const Route = createFileRoute("/dashboard/settings/logs")({
  loader: () => loadLogsTabs(),
  pendingComponent: () => <PageLoading header={HEADER} layout="list" toolbar columns={5} />,
  component: function Logs() {
    const { canCustomer } = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        {HEADER}
        <RoutedTabNav
          ariaLabel="Activity log sections"
          tabs={[{ href: "/dashboard/settings/logs", label: "All activity" }, ...(canCustomer ? [{ href: "/dashboard/settings/logs/customers", label: "Customer logs" }] : [])]}
        />
        <Outlet />
      </div>
    );
  },
});

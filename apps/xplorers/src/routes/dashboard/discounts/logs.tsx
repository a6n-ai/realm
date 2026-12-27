import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@foundry/navigation/page-loading";
import { DiscountLogsView } from "@/app/(dashboard)/dashboard/discounts/logs/discount-logs-view";
import { loadDiscountLogs } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/logs")({
  loader: () => loadDiscountLogs(),
  pendingComponent: () => <PageLoading layout="list" columns={4} />,
  component: function DiscountLogsPage() {
    return <DiscountLogsView {...Route.useLoaderData()} />;
  },
});

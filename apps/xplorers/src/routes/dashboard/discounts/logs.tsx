import { createFileRoute } from "@tanstack/react-router";
import { SkeletonTable } from "@foundry/design-system";
import { DiscountLogsView } from "@/app/(dashboard)/dashboard/discounts/logs/discount-logs-view";
import { loadDiscountLogs } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/logs")({
  loader: () => loadDiscountLogs(),
  pendingComponent: () => <SkeletonTable columns={4} />,
  component: function DiscountLogsPage() {
    return <DiscountLogsView {...Route.useLoaderData()} />;
  },
});

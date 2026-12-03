import { createFileRoute } from "@tanstack/react-router";
import { DiscountLogs } from "@/app/(dashboard)/dashboard/discounts/logs/discount-logs";
import Loading from "@/app/(dashboard)/dashboard/discounts/logs/loading";
import { DISCOUNT_LOGS_SPEC } from "../../../components/discount-specs";
import { loadDiscountLogs } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/logs")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadDiscountLogs({ data: deps.query }),
  pendingComponent: Loading,
  component: function DiscountLogsPage() {
    return (
      <div className="grid grid-cols-1 gap-6">
        <DiscountLogs {...Route.useLoaderData()} spec={DISCOUNT_LOGS_SPEC} />
      </div>
    );
  },
});

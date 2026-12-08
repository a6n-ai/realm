import { createFileRoute } from "@tanstack/react-router";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import Loading from "@/app/(dashboard)/dashboard/analytics/operations/loading";
import { DeliveriesCalendarView, DeliveryStatusesView, DriversView, OperationsFrame, SkipsView } from "@/app/(dashboard)/dashboard/analytics/operations/operations-views";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadOperations } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/operations")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadOperations({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function OperationsPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    return (
      <OperationsFrame
        stats={slot(tab.stats, <AnalyticsStatCardsSkeleton rows={1} />, (items) => <StatWireCards items={items} />)}
        calendar={slot(tab.calendar, <ChartSkeleton height={tab.calendarHeight} />, (data) => <DeliveriesCalendarView data={data} />)}
        drivers={slot(tab.drivers, chart, (rows) => <DriversView rows={rows} />)}
        skips={slot(tab.skips, chart, (data) => <SkipsView data={data} />)}
        statuses={slot(tab.statuses, chart, (parts) => <DeliveryStatusesView parts={parts} />)}
      />
    );
  },
});

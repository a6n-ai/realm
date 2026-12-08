import { createFileRoute } from "@tanstack/react-router";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import { TrendView } from "@/app/(dashboard)/dashboard/analytics/overview/overview-views";
import Loading from "@/app/(dashboard)/dashboard/analytics/revenue/loading";
import { NeedsReview } from "@/app/(dashboard)/dashboard/analytics/revenue/needs-review";
import { CalendarView, DiscountsView, FreeView, MethodsView, OwedView, RangeView, RevenueFrame, StatusesView } from "@/app/(dashboard)/dashboard/analytics/revenue/revenue-views";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { Skeleton } from "@foundry/ui/skeleton";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadRevenue } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/revenue")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadRevenue({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function RevenuePage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    return (
      <RevenueFrame
        unit={tab.unit}
        range={slot(tab.range, <Skeleton className="h-8 w-64" />, (label) => <RangeView label={label} />)}
        kpis={slot(tab.kpis, <AnalyticsStatCardsSkeleton rows={2} />, (items) => <StatWireCards items={items} />)}
        trend={slot(tab.trend, chart, (data) => <TrendView data={data} daily={tab.unit === "day"} />)}
        calendar={slot(tab.calendar, <ChartSkeleton height={tab.calendarHeight} />, (data) => <CalendarView data={data} />)}
        owed={slot(tab.owed, chart, (data) => <OwedView data={data} />)}
        statuses={slot(tab.statuses, chart, (parts) => <StatusesView parts={parts} />)}
        methods={slot(tab.methods, chart, (parts) => <MethodsView parts={parts} />)}
        discounts={slot(tab.discounts, chart, (data) => <DiscountsView data={data} />)}
        free={slot(tab.free, <ChartCard title="Free tiffins"><ChartSkeleton /></ChartCard>, (data) => <FreeView data={data} />)}
        review={slot(tab.review, <ChartSkeleton height={160} />, (rows) => <NeedsReview rows={rows} />)}
      />
    );
  },
});

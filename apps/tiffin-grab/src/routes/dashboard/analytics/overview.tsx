import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/analytics/overview/loading";
import { CohortView, OverviewFrame, ScorecardView, StatusView, TrendView, TrialView } from "@/app/(dashboard)/dashboard/analytics/overview/overview-views";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadOverview } from "../../../lib/analytics-pages.fns";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";

export const Route = createFileRoute("/dashboard/analytics/overview")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: ({ deps }) => loadOverview({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function OverviewPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    return (
      <OverviewFrame
        unit={tab.unit}
        stats={slot(tab.stats, <AnalyticsStatCardsSkeleton rows={2} />, (items) => <StatWireCards items={items} />)}
        trend={slot(tab.trend, chart, (data) => <TrendView data={data} daily={tab.unit === "day"} />)}
        cohort={slot(tab.cohort, chart, (parts) => <CohortView parts={parts} />)}
        trial={slot(tab.trial, <ChartSkeleton height={300} />, (t) => <TrialView t={t} />)}
        status={slot(tab.status, chart, (parts) => <StatusView parts={parts} />)}
        scorecard={slot(tab.scorecard, <ChartSkeleton height={320} />, (data) => <ScorecardView data={data} />)}
      />
    );
  },
});

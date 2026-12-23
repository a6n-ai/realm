import { createFileRoute } from "@tanstack/react-router";
import {
  AttentionView,
  CategoriesView,
  ComplaintCalendarView,
  ComplaintPlansView,
  ComplaintsFrame,
  ComplaintStatusesView,
  RepeatsView,
  SubcategoriesView,
  ZonesView,
} from "@/app/(dashboard)/dashboard/analytics/complaints/complaints-views";
import Loading from "@/app/(dashboard)/dashboard/analytics/complaints/loading";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { rankedHeight } from "@/components/dashboard/analytics/chart-math";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadComplaints } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/complaints")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadComplaints({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function ComplaintsPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    const ranked = <ChartSkeleton height={rankedHeight(9)} />;
    return (
      <ComplaintsFrame
        kpis={slot(tab.kpis, <AnalyticsStatCardsSkeleton rows={1} />, (items) => <StatWireCards items={items} />)}
        attention={slot(tab.attention, chart, (cards) => <AttentionView cards={cards} />)}
        calendar={slot(tab.calendar, <ChartSkeleton height={tab.calendarHeight} />, (data) => <ComplaintCalendarView data={data} />)}
        zones={slot(tab.zones, ranked, (rows) => <ZonesView rows={rows} />)}
        categories={slot(tab.categories, ranked, (rows) => <CategoriesView rows={rows} />)}
        subcategories={slot(tab.subcategories, <ChartSkeleton height={rankedHeight(11)} />, (rows) => <SubcategoriesView rows={rows} />)}
        statuses={slot(tab.statuses, chart, (parts) => <ComplaintStatusesView parts={parts} />)}
        plans={slot(tab.plans, chart, (parts) => <ComplaintPlansView parts={parts} />)}
        repeats={slot(tab.repeats, chart, (items) => <RepeatsView items={items} />)}
      />
    );
  },
});

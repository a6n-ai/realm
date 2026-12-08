import { createFileRoute } from "@tanstack/react-router";
import { CitiesView, CustomersFrame, MixView, SignupCalendarView, SignupsView } from "@/app/(dashboard)/dashboard/analytics/customers/customers-views";
import Loading from "@/app/(dashboard)/dashboard/analytics/customers/loading";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadCustomers } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/customers")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadCustomers({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function CustomersPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    return (
      <CustomersFrame
        unit={tab.unit}
        stats={slot(tab.stats, <AnalyticsStatCardsSkeleton rows={1} />, (items) => <StatWireCards items={items} />)}
        signups={slot(tab.signups, chart, (data) => <SignupsView data={data} />)}
        calendar={slot(tab.calendar, <ChartSkeleton height={tab.calendarHeight} />, (data) => <SignupCalendarView data={data} />)}
        mix={slot(tab.mix, chart, (parts) => <MixView parts={parts} />)}
        cities={slot(tab.cities, chart, (rows) => <CitiesView rows={rows} />)}
      />
    );
  },
});

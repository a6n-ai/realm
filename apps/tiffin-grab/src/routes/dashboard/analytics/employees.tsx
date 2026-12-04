import { createFileRoute } from "@tanstack/react-router";
import { EmployeesFrame, RepCardsView, RepLeadsView, RepRevenueView, RepTicketsView, TableRowsSkeleton, WorkloadView } from "@/app/(dashboard)/dashboard/analytics/employees/employees-views";
import Loading from "@/app/(dashboard)/dashboard/analytics/employees/loading";
import { EmployeeRollupTable } from "@/app/(dashboard)/dashboard/analytics/employees/rollup-table";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { Skeleton } from "@foundry/ui/skeleton";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadEmployees } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/employees")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadEmployees({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function EmployeesPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    return (
      <EmployeesFrame
        stats={slot(tab.stats, <AnalyticsStatCardsSkeleton rows={1} />, (items) => <StatWireCards items={items} />)}
        cards={slot(tab.cards, <Skeleton className="h-40 w-full" />, (reps) => <RepCardsView reps={reps} />)}
        revenue={slot(tab.revenue, chart, (data) => <RepRevenueView data={data} />)}
        workload={slot(tab.workload, chart, (parts) => <WorkloadView parts={parts} />)}
        leads={slot(tab.leads, chart, (parts) => <RepLeadsView parts={parts} />)}
        tickets={slot(tab.tickets, chart, (parts) => <RepTicketsView parts={parts} />)}
        table={slot(tab.table, <TableRowsSkeleton />, (rows) => <EmployeeRollupTable rows={rows} />)}
      />
    );
  },
});

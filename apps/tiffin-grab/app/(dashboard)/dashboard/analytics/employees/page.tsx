import { cache, Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { employeesCards, employeesLeads, employeesRevenue, employeesSources, employeesStats, employeesTable, employeesTickets, employeesWorkload } from "@/lib/analytics/pages/employees.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { requirePagePermission } from "@/lib/auth/guards";
import { Skeleton } from "@foundry/ui/skeleton";
import { StatWireCards } from "../stat-wire-cards";
import { EmployeesFrame, RepCardsView, RepLeadsView, RepRevenueView, RepTicketsView, TableRowsSkeleton, WorkloadView } from "./employees-views";
import { EmployeeRollupTable } from "./rollup-table";

const sources = cache(employeesSources);

export default async function EmployeesAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const resolved = await scopeOrAlert("/dashboard/analytics/employees", await searchParams);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  const chart = <ChartSkeleton />;
  return (
    <Can perms={{ finance: ["read"] }} fallback={<NoAccessNote />}>
      <EmployeesFrame
        stats={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}><Stats scope={scope} /></Suspense>}
        cards={<Suspense fallback={<Skeleton className="h-40 w-full" />}><Cards scope={scope} /></Suspense>}
        revenue={<Suspense fallback={chart}><Revenue scope={scope} /></Suspense>}
        workload={<Suspense fallback={chart}><Workload scope={scope} /></Suspense>}
        leads={<Suspense fallback={chart}><Leads scope={scope} /></Suspense>}
        tickets={<Suspense fallback={chart}><Tickets scope={scope} /></Suspense>}
        table={<Suspense fallback={<TableRowsSkeleton />}><Table scope={scope} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope };

async function Stats({ scope }: Props) {
  return <StatWireCards items={await employeesStats(sources(scope))} />;
}
async function Cards({ scope }: Props) {
  return <RepCardsView reps={await employeesCards(sources(scope))} />;
}
async function Revenue({ scope }: Props) {
  return <RepRevenueView data={await employeesRevenue(sources(scope))} />;
}
async function Workload({ scope }: Props) {
  return <WorkloadView parts={await employeesWorkload(sources(scope))} />;
}
async function Leads({ scope }: Props) {
  return <RepLeadsView parts={await employeesLeads(sources(scope))} />;
}
async function Tickets({ scope }: Props) {
  return <RepTicketsView parts={await employeesTickets(sources(scope))} />;
}
async function Table({ scope }: Props) {
  return <EmployeeRollupTable rows={await employeesTable(sources(scope))} />;
}

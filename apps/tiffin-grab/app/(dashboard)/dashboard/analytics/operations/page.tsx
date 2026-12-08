import { cache, Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { operationsCalendar, operationsDrivers, operationsLayout, operationsSkips, operationsSources, operationsStats, operationsStatuses } from "@/lib/analytics/pages/operations.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { requirePagePermission } from "@/lib/auth/guards";
import { StatWireCards } from "../stat-wire-cards";
import { DeliveriesCalendarView, DeliveryStatusesView, DriversView, OperationsFrame, SkipsView } from "./operations-views";

const sources = cache(operationsSources);

export default async function OperationsAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const resolved = await scopeOrAlert("/dashboard/analytics/operations", await searchParams);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  return (
    <Can perms={{ delivery: ["read"] }} fallback={<NoAccessNote />}>
      <OperationsFrame
        stats={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}><Stats scope={scope} /></Suspense>}
        calendar={<Suspense fallback={<ChartSkeleton height={operationsLayout(scope).calendarHeight} />}><Calendar scope={scope} /></Suspense>}
        drivers={<Suspense fallback={<ChartSkeleton />}><Drivers scope={scope} /></Suspense>}
        skips={<Suspense fallback={<ChartSkeleton />}><Skips scope={scope} /></Suspense>}
        statuses={<Suspense fallback={<ChartSkeleton />}><Statuses scope={scope} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope };

async function Stats({ scope }: Props) {
  return <StatWireCards items={await operationsStats(sources(scope))} />;
}
async function Calendar({ scope }: Props) {
  return <DeliveriesCalendarView data={await operationsCalendar(sources(scope))} />;
}
async function Drivers({ scope }: Props) {
  return <DriversView rows={await operationsDrivers(sources(scope))} />;
}
async function Skips({ scope }: Props) {
  return <SkipsView data={await operationsSkips(sources(scope))} />;
}
async function Statuses({ scope }: Props) {
  return <DeliveryStatusesView parts={await operationsStatuses(sources(scope))} />;
}

import { cache, Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { revenueCalendar, revenueDiscounts, revenueFree, revenueKpis, revenueLayout, revenueMethods, revenueNeedsReview, revenueOwed, revenueRange, revenueSources, revenueStatuses, revenueTrend } from "@/lib/analytics/pages/revenue.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { requirePagePermission } from "@/lib/auth/guards";
import { Skeleton } from "@foundry/ui/skeleton";
import { TrendView } from "../overview/overview-views";
import { StatWireCards } from "../stat-wire-cards";
import { NeedsReview } from "./needs-review";
import { CalendarView, DiscountsView, FreeView, MethodsView, OwedView, RangeView, RevenueFrame, StatusesView } from "./revenue-views";

const sources = cache(revenueSources);

export default async function RevenueAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const resolved = await scopeOrAlert("/dashboard/analytics/revenue", await searchParams);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  const { unit, calendarHeight } = revenueLayout(scope);
  const chart = <ChartSkeleton />;
  return (
    <Can perms={{ finance: ["read"] }} fallback={<NoAccessNote />}>
      <RevenueFrame
        unit={unit}
        range={<Suspense fallback={<Skeleton className="h-8 w-64" />}><Range scope={scope} /></Suspense>}
        kpis={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={2} />}><Kpis scope={scope} /></Suspense>}
        trend={<Suspense fallback={chart}><Trend scope={scope} daily={unit === "day"} /></Suspense>}
        calendar={<Suspense fallback={<ChartSkeleton height={calendarHeight} />}><Calendar scope={scope} /></Suspense>}
        owed={<Suspense fallback={chart}><Owed scope={scope} /></Suspense>}
        statuses={<Suspense fallback={chart}><Statuses scope={scope} /></Suspense>}
        methods={<Suspense fallback={chart}><Methods scope={scope} /></Suspense>}
        discounts={<Suspense fallback={chart}><Discounts scope={scope} /></Suspense>}
        free={<Suspense fallback={<ChartCard title="Free tiffins"><ChartSkeleton /></ChartCard>}><Free scope={scope} /></Suspense>}
        review={<Suspense fallback={<ChartSkeleton height={160} />}><Review scope={scope} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope };

async function Trend({ scope, daily }: Props & { daily: boolean }) {
  return <TrendView data={await revenueTrend(sources(scope))} daily={daily} />;
}
async function Range({ scope }: Props) {
  return <RangeView label={await revenueRange(sources(scope))} />;
}
async function Kpis({ scope }: Props) {
  return <StatWireCards items={await revenueKpis(sources(scope))} />;
}
async function Calendar({ scope }: Props) {
  return <CalendarView data={await revenueCalendar(sources(scope))} />;
}
async function Owed({ scope }: Props) {
  return <OwedView data={await revenueOwed(sources(scope))} />;
}
async function Statuses({ scope }: Props) {
  return <StatusesView parts={await revenueStatuses(sources(scope))} />;
}
async function Methods({ scope }: Props) {
  return <MethodsView parts={await revenueMethods(sources(scope))} />;
}
async function Discounts({ scope }: Props) {
  return <DiscountsView data={await revenueDiscounts(sources(scope))} />;
}
async function Free({ scope }: Props) {
  return <FreeView data={await revenueFree(sources(scope))} />;
}
async function Review({ scope }: Props) {
  return <NeedsReview rows={await revenueNeedsReview(sources(scope))} />;
}

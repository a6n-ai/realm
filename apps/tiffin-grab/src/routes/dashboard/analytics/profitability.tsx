import { createFileRoute } from "@tanstack/react-router";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import { AssumptionChips } from "@/app/(dashboard)/dashboard/analytics/profitability/assumption-chips";
import Loading from "@/app/(dashboard)/dashboard/analytics/profitability/loading";
import { CardsView, CostsView, MigratedView, NavView, OrderWeeksView, ProfitabilityFrame, ProfitTrendView, UnratedView } from "@/app/(dashboard)/dashboard/analytics/profitability/profitability-views";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { Skeleton } from "@foundry/ui/skeleton";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadProfitability } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/profitability")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: ({ deps }) => loadProfitability({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function ProfitabilityPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    const tall = <ChartSkeleton height={320} />;
    return (
      <ProfitabilityFrame
        grain={tab.grain}
        nav={slot(tab.nav, <Skeleton className="h-10 w-full max-w-xl" />, (data) => <NavView data={data} />)}
        assumptions={slot(tab.assumptions, <Skeleton className="h-8 w-full max-w-3xl" />, (current) => <AssumptionChips current={current} />)}
        headline={slot(tab.headline, <AnalyticsStatCardsSkeleton rows={1} />, (items) => <StatWireCards items={items} />)}
        migrated={slot(tab.migrated, null, (text) => <MigratedView text={text} />)}
        unrated={slot(tab.unrated, null, (text) => <UnratedView text={text} />)}
        cards={slot(tab.cards, tall, (data) => <CardsView data={data} />)}
        trend={slot(tab.trend, chart, (data) => <ProfitTrendView data={data} />)}
        costs={slot(tab.costs, chart, (data) => <CostsView data={data} />)}
        orderWeeks={slot(tab.orderWeeks, tall, (data) => <OrderWeeksView data={data} />)}
      />
    );
  },
});

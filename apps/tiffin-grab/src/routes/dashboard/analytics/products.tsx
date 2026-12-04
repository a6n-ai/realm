import { createFileRoute } from "@tanstack/react-router";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import Loading from "@/app/(dashboard)/dashboard/analytics/products/loading";
import { AddonsView, ContextLine, DishesView, LengthsView, PlanSplitView, ProductsFrame, SalesView, SizeTreemapView, TierByDietView, TiersView } from "@/app/(dashboard)/dashboard/analytics/products/products-views";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { Skeleton } from "@foundry/ui/skeleton";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadProducts } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/products")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadProducts({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function ProductsPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    const tall = <ChartSkeleton height={340} />;
    return (
      <ProductsFrame
        finance={tab.finance}
        context={slot(tab.context, <Skeleton className="h-5 w-full max-w-xl" />, (text) => <ContextLine text={text} />)}
        stats={slot(tab.stats, <AnalyticsStatCardsSkeleton rows={1} />, (items) => <StatWireCards items={items} />)}
        sizes={slot(tab.sizes, tall, (metrics) => <SizeTreemapView metrics={metrics} />)}
        split={slot(tab.sizes, chart, (metrics) => <PlanSplitView metrics={metrics} />)}
        tiers={slot(tab.tiers, chart, (parts) => <TiersView parts={parts} />)}
        tierByDiet={slot(tab.tierByDiet, chart, (data) => <TierByDietView data={data} />)}
        addons={slot(tab.addons, chart, (data) => <AddonsView data={data} />)}
        lengths={slot(tab.lengths, chart, (data) => <LengthsView data={data} />)}
        sales={slot(tab.sales, tall, (data) => <SalesView data={data} />)}
        dishes={slot(tab.dishes, tall, (data) => <DishesView data={data} />)}
      />
    );
  },
});

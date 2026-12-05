import { cache, Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { productsAddons, productsContext, productsDishes, productsLengths, productsSales, productsSizes, productsSources, productsStats, productsTierByDiet, productsTiers } from "@/lib/analytics/pages/products.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { can, requirePagePermission } from "@/lib/auth/guards";
import { Skeleton } from "@foundry/ui/skeleton";
import { StatWireCards } from "../stat-wire-cards";
import { AddonsView, ContextLine, DishesView, LengthsView, PlanSplitView, ProductsFrame, SalesView, SizeTreemapView, TierByDietView, TiersView } from "./products-views";

// Keyed by the scope object and the flag, so the sections of one request share their queries.
const sources = cache(productsSources);

export default async function ProductsAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const resolved = await scopeOrAlert("/dashboard/analytics/products", await searchParams);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  const finance = await can({ finance: ["read"] });
  const props = { scope, finance };
  const chart = <ChartSkeleton />;
  const tall = <ChartSkeleton height={340} />;
  return (
    <Can perms={{ order: ["read"] }} fallback={<NoAccessNote />}>
      <ProductsFrame
        finance={finance}
        context={<Suspense fallback={<Skeleton className="h-5 w-full max-w-xl" />}><Context {...props} /></Suspense>}
        stats={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}><Stats {...props} /></Suspense>}
        sizes={<Suspense fallback={tall}><Sizes {...props} /></Suspense>}
        tiers={<Suspense fallback={chart}><Tiers {...props} /></Suspense>}
        tierByDiet={<Suspense fallback={chart}><TierByDiet {...props} /></Suspense>}
        split={<Suspense fallback={chart}><Split {...props} /></Suspense>}
        addons={<Suspense fallback={chart}><Addons {...props} /></Suspense>}
        lengths={<Suspense fallback={chart}><Lengths {...props} /></Suspense>}
        sales={<Suspense fallback={tall}><Sales {...props} /></Suspense>}
        dishes={<Suspense fallback={tall}><Dishes {...props} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope; finance: boolean };
const from = ({ scope, finance }: Props) => sources(scope, finance);

async function Context(p: Props) {
  return <ContextLine text={await productsContext(from(p))} />;
}
async function Stats(p: Props) {
  return <StatWireCards items={await productsStats(from(p))} />;
}
async function Sizes(p: Props) {
  return <SizeTreemapView metrics={await productsSizes(from(p))} />;
}
async function Split(p: Props) {
  return <PlanSplitView metrics={await productsSizes(from(p))} />;
}
async function Tiers(p: Props) {
  return <TiersView parts={await productsTiers(from(p))} />;
}
async function TierByDiet(p: Props) {
  return <TierByDietView data={await productsTierByDiet(from(p))} />;
}
async function Addons(p: Props) {
  return <AddonsView data={await productsAddons(from(p))} />;
}
async function Lengths(p: Props) {
  return <LengthsView data={await productsLengths(from(p))} />;
}
async function Sales(p: Props) {
  return <SalesView data={await productsSales(from(p))} />;
}
async function Dishes(p: Props) {
  return <DishesView data={await productsDishes(from(p))} />;
}

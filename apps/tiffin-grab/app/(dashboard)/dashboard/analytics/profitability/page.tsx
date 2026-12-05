import { cache, Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { profitabilityAssumptions, profitabilityCards, profitabilityCosts, profitabilityHeadline, profitabilityMigrated, profitabilityNav, profitabilityOrderWeeks, profitabilitySources, profitabilityTrend, profitabilityUnrated, profitabilityView } from "@/lib/analytics/pages/profitability.page-data";
import { requirePagePermission } from "@/lib/auth/guards";
import { Skeleton } from "@foundry/ui/skeleton";
import { StatWireCards } from "../stat-wire-cards";
import { AssumptionChips } from "./assumption-chips";
import { CardsView, CostsView, MigratedView, NavView, OrderWeeksView, ProfitabilityFrame, ProfitTrendView, UnratedView } from "./profitability-views";

type View = ReturnType<typeof profitabilityView>;

// Keyed by the view object, so the sections of one render share a single report.
const sources = cache(profitabilitySources);

export default async function ProfitabilityAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const sp = await searchParams;
  const resolved = await scopeOrAlert("/dashboard/analytics/profitability", sp);
  if (!resolved.scope) return resolved.alert;
  const view = profitabilityView(resolved.scope, sp);
  const chart = <ChartSkeleton />;
  const tall = <ChartSkeleton height={320} />;
  return (
    <Can perms={{ finance: ["read"] }} fallback={<NoAccessNote />}>
      <ProfitabilityFrame
        grain={view.grain}
        nav={<Suspense fallback={<Skeleton className="h-10 w-full max-w-xl" />}><Nav view={view} /></Suspense>}
        assumptions={<Suspense fallback={<Skeleton className="h-8 w-full max-w-3xl" />}><Assumptions view={view} /></Suspense>}
        headline={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}><Headline view={view} /></Suspense>}
        migrated={<Suspense fallback={null}><Migrated view={view} /></Suspense>}
        unrated={<Suspense fallback={null}><Unrated view={view} /></Suspense>}
        cards={<Suspense fallback={tall}><Cards view={view} /></Suspense>}
        trend={<Suspense fallback={chart}><Trend view={view} /></Suspense>}
        costs={<Suspense fallback={chart}><Costs view={view} /></Suspense>}
        orderWeeks={<Suspense fallback={tall}><OrderWeeks view={view} /></Suspense>}
      />
    </Can>
  );
}

type Props = { view: View };

async function Nav({ view }: Props) {
  return <NavView data={await profitabilityNav(sources(view))} />;
}
async function Assumptions({ view }: Props) {
  return <AssumptionChips current={await profitabilityAssumptions(sources(view))} />;
}
async function Headline({ view }: Props) {
  return <StatWireCards items={await profitabilityHeadline(sources(view))} />;
}
async function Migrated({ view }: Props) {
  return <MigratedView text={await profitabilityMigrated(sources(view))} />;
}
async function Unrated({ view }: Props) {
  return <UnratedView text={await profitabilityUnrated(sources(view))} />;
}
async function Cards({ view }: Props) {
  return <CardsView data={await profitabilityCards(sources(view))} />;
}
async function Trend({ view }: Props) {
  return <ProfitTrendView data={await profitabilityTrend(sources(view))} />;
}
async function Costs({ view }: Props) {
  return <CostsView data={await profitabilityCosts(sources(view))} />;
}
async function OrderWeeks({ view }: Props) {
  return <OrderWeeksView data={await profitabilityOrderWeeks(sources(view))} />;
}

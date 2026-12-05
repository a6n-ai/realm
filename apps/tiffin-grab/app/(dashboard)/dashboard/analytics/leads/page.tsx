import { cache, Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { leadsBySource, leadsFlow, leadsLostReasons, leadsRenewalRounds, leadsSources, leadsStages, leadsStats } from "@/lib/analytics/pages/leads.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { requirePagePermission } from "@/lib/auth/guards";
import { StatWireCards } from "../stat-wire-cards";
import { FlowView, LeadsFrame, LostReasonsView, RenewalRoundsView, SourcesView, StagesView } from "./leads-views";

const sources = cache(leadsSources);

export default async function LeadsAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const resolved = await scopeOrAlert("/dashboard/analytics/leads", await searchParams);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  const chart = <ChartSkeleton />;
  return (
    <Can perms={{ inquiry: ["read"] }} fallback={<NoAccessNote />}>
      <LeadsFrame
        stats={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}><Stats scope={scope} /></Suspense>}
        stages={<Suspense fallback={chart}><Stages scope={scope} /></Suspense>}
        flow={<Suspense fallback={chart}><Flow scope={scope} /></Suspense>}
        sources={<Suspense fallback={chart}><Sources scope={scope} /></Suspense>}
        lost={<Suspense fallback={chart}><Lost scope={scope} /></Suspense>}
        rounds={<Suspense fallback={chart}><Rounds scope={scope} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope };

async function Stats({ scope }: Props) {
  return <StatWireCards items={await leadsStats(sources(scope))} />;
}
async function Stages({ scope }: Props) {
  return <StagesView data={await leadsStages(sources(scope))} />;
}
async function Flow({ scope }: Props) {
  return <FlowView data={await leadsFlow(sources(scope))} />;
}
async function Sources({ scope }: Props) {
  return <SourcesView rows={await leadsBySource(sources(scope))} />;
}
async function Lost({ scope }: Props) {
  return <LostReasonsView data={await leadsLostReasons(sources(scope))} />;
}
async function Rounds({ scope }: Props) {
  return <RenewalRoundsView rows={await leadsRenewalRounds(sources(scope))} />;
}

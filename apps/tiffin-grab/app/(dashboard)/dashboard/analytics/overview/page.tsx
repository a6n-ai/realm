import { cache, Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { overviewCohort, overviewScorecard, overviewSources, overviewStats, overviewStatus, overviewTrend, overviewTrial, overviewUnit } from "@/lib/analytics/pages/overview.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import type { AnalyticsSearchParams } from "@/lib/analytics/shared-filter-params";
import { requirePagePermission } from "@/lib/auth/guards";
import { StatWireCards } from "../stat-wire-cards";
import { CohortView, OverviewFrame, ScorecardView, StatusView, TrendView, TrialView } from "./overview-views";

// One set of sources per request, so sections share the reports they have in common.
const sources = cache(overviewSources);

export default async function OverviewAnalyticsPage({ searchParams }: { searchParams: Promise<AnalyticsSearchParams> }) {
  await requirePagePermission({ analytics: ["read"] });
  const sp = await searchParams;
  const resolved = await scopeOrAlert("/dashboard/analytics/overview", sp);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  const unit = overviewUnit(scope);
  return (
    <Can perms={{ finance: ["read"], order: ["read"], customer: ["read"], ticket: ["read"] }} fallback={<NoAccessNote />}>
      <OverviewFrame
        unit={unit}
        stats={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={2} />}><Stats sp={sp} scope={scope} /></Suspense>}
        trend={<Suspense fallback={<ChartSkeleton />}><Trend scope={scope} daily={unit === "day"} /></Suspense>}
        cohort={<Suspense fallback={<ChartSkeleton />}><Cohort scope={scope} /></Suspense>}
        trial={<Suspense fallback={<ChartSkeleton height={300} />}><Trial scope={scope} /></Suspense>}
        status={<Suspense fallback={<ChartSkeleton />}><Status scope={scope} /></Suspense>}
        scorecard={<Suspense fallback={<ChartSkeleton height={320} />}><Scorecard scope={scope} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope };

async function Stats({ sp, scope }: Props & { sp: AnalyticsSearchParams }) {
  return <StatWireCards items={await overviewStats(sources(scope), sp)} />;
}
async function Trend({ scope, daily }: Props & { daily: boolean }) {
  return <TrendView data={await overviewTrend(sources(scope))} daily={daily} />;
}
async function Cohort({ scope }: Props) {
  return <CohortView parts={await overviewCohort(sources(scope))} />;
}
async function Trial({ scope }: Props) {
  return <TrialView t={await overviewTrial(sources(scope))} />;
}
async function Status({ scope }: Props) {
  return <StatusView parts={await overviewStatus(sources(scope))} />;
}
async function Scorecard({ scope }: Props) {
  return <ScorecardView data={await overviewScorecard(sources(scope))} />;
}

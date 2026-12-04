import { createFileRoute } from "@tanstack/react-router";
import ErrorScreen from "@/app/(dashboard)/dashboard/analytics/error";
import { FlowView, LeadsFrame, LostReasonsView, RenewalRoundsView, SourcesView, StagesView } from "@/app/(dashboard)/dashboard/analytics/leads/leads-views";
import Loading from "@/app/(dashboard)/dashboard/analytics/leads/loading";
import { StatWireCards } from "@/app/(dashboard)/dashboard/analytics/stat-wire-cards";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { slot, TabBlocked } from "../../../components/analytics-slot";
import { segmentFailed } from "../../../components/segment-failed";
import { loadLeads } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/leads")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadLeads({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(ErrorScreen),
  component: function LeadsPage() {
    const tab = Route.useLoaderData();
    if (tab.state !== "ready") return <TabBlocked tab={tab} />;
    const chart = <ChartSkeleton />;
    return (
      <LeadsFrame
        stats={slot(tab.stats, <AnalyticsStatCardsSkeleton rows={1} />, (items) => <StatWireCards items={items} />)}
        stages={slot(tab.stages, chart, (data) => <StagesView data={data} />)}
        flow={slot(tab.flow, chart, (data) => <FlowView data={data} />)}
        sources={slot(tab.sources, chart, (rows) => <SourcesView rows={rows} />)}
        lost={slot(tab.lost, chart, (data) => <LostReasonsView data={data} />)}
        rounds={slot(tab.rounds, chart, (rows) => <RenewalRoundsView rows={rows} />)}
      />
    );
  },
});

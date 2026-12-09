import type { ReactNode } from "react";
import Link from "@/lib/web/link";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { BreakdownList } from "@/components/dashboard/analytics/breakdown-list";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { FunnelChart, SankeyChart } from "@/components/dashboard/analytics/charts";
import type { leadsBySource, leadsFlow, leadsLostReasons, leadsRenewalRounds, leadsStages } from "@/lib/analytics/pages/leads.page-data";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "stats" | "stages" | "flow" | "sources" | "lost" | "rounds";

export function LeadsFrame({ stats, stages, flow, sources, lost, rounds }: Record<Slot, ReactNode>) {
  return (
    <div className="flex flex-col gap-6">
      <AnalyticsIntro description="Inquiries by stage, why they were lost, and which sources convert." />
      {stats}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Lead stages" subtitle="How far leads got in the pipeline" info="Each step counts leads that reached at least that stage: a converted lead passed through every earlier one. Lost leads count only in All leads, since we do not know where they dropped out.">
          {stages}
        </ChartCard>
        <ChartCard title="Where each source's leads went" subtitle="Source to converted, lost or still open" info="Leads in range by source and where they are now. Top 5 sources, the rest folded into Other. Overall conversion is in the cards above.">
          {flow}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Source performance" subtitle="Leads and conversion rate by source" info="Open a source to see those inquiries.">
          {sources}
        </ChartCard>
        <ChartCard title="Lost reasons" subtitle="Leads marked lost, and renewals not renewed">
          {lost}
        </ChartCard>
      </div>
      <ChartCard title="Renewals by round" subtitle="Renewals due and renewed in each round" info="Each renewal of a plan: due when the plan nears its end, renewed when the next plan is booked. Renewal 4 counts every renewal from the 4th on.">
        {rounds}
      </ChartCard>
    </div>
  );
}

export function StagesView({ data }: { data: Loaded<typeof leadsStages> }) {
  return (
    <FunnelChart
      steps={data.steps}
      footnote={
        <Link href={data.lostHref} className="hover:text-foreground transition-colors">
          {data.lost.toLocaleString()} lost
        </Link>
      }
    />
  );
}

export function FlowView({ data }: { data: Loaded<typeof leadsFlow> }) {
  return <SankeyChart {...data} />;
}

export function SourcesView({ rows }: { rows: Loaded<typeof leadsBySource> }) {
  return <BreakdownList rows={rows} emptyLabel="No leads yet." />;
}

export function LostReasonsView({ data }: { data: Loaded<typeof leadsLostReasons> }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs font-medium">Leads</p>
        <BreakdownList rows={data.leads} emptyLabel="No leads marked lost in range." />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs font-medium">Renewals</p>
        <BreakdownList rows={data.renewals} emptyLabel="No renewals not renewed in range." />
      </div>
    </div>
  );
}

export function RenewalRoundsView({ rows }: { rows: Loaded<typeof leadsRenewalRounds> }) {
  return <BreakdownList rows={rows} emptyLabel="No renewals due in range." />;
}

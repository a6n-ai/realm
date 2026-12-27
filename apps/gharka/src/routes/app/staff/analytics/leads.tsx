import { createFileRoute, useSearch } from "@tanstack/react-router";
import { BreakdownList } from "../../../../components/analytics/breakdown-list";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { FunnelChart, SankeyChart } from "../../../../components/analytics/charts";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { LOST_LABEL } from "../../../../components/inquiries/forms";
import { StatCards } from "../../../../components/page/stat";
import { reachedStages } from "../../../../lib/analytics/lead-funnel";
import { leadsAnalyticsFn } from "../../../../lib/analytics/leads.fns";
import type { AnalyticsSearch } from "../../../../lib/analytics/schemas";
import { buildSourceFlow } from "../../../../lib/analytics/source-flow";

export const Route = createFileRoute("/app/staff/analytics/leads")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => leadsAnalyticsFn({ data: deps }),
  ...tabStates,
  component: LeadsTab,
});

const STAGE = { new: ["All leads", "c2"], contacted: ["Responded", "c3"], follow_up: ["Follow-up", "c5"], converted: ["Took a plan", "success"] } as const;

function LeadsTab() {
  const d = Route.useLoaderData();
  const { area } = useSearch({ strict: false }) as AnalyticsSearch;
  if (!d) return <Tab denied />;
  const steps = reachedStages(d.stages).map(({ key, reached }) => ({ label: STAGE[key][0], value: reached, tone: STAGE[key][1] }));
  return (
    <Tab>
      {area ? <p className="text-sm text-muted-foreground">Inquiries have no area, so the area filter only applies to direct buyers and renewals here.</p> : null}
      <StatCards
        items={[
          { label: "Total leads", value: d.total, hint: "Inquiries received in range" },
          { label: "Converted", value: d.converted, hint: d.conversionRatePct == null ? "Inquiries that became an order" : `Marked in range. ${d.conversionRatePct}% of this range's leads have converted` },
          { label: "Lost", value: d.lost, hint: "Inquiries marked lost in range" },
          { label: "Direct buyers", value: d.direct, hint: "First order in range, without an inquiry" },
        ]}
      />
      <Pair>
        <ChartCard title="Lead stages" subtitle="How far leads got in the pipeline" info="Each step counts leads that reached at least that stage. Lost leads count only in All leads, since we do not know where they dropped out.">
          <FunnelChart steps={steps} footnote={`${(d.stages.lost ?? 0).toLocaleString()} lost`} />
        </ChartCard>
        <ChartCard title="Where each source's leads went" subtitle="Source to converted, lost or still open" info="Leads received in range by source and where they are now. Top 5 sources, the rest folded into Other.">
          <SankeyChart {...buildSourceFlow(d.sources)} />
        </ChartCard>
      </Pair>
      <Pair>
        <ChartCard title="Source performance" subtitle="Leads and conversion rate by source" info="Leads received in range and where they are now.">
          <BreakdownList rows={d.sources.map((s) => ({ label: s.source, n: s.total, meta: `${s.converted} converted · ${s.conversionRatePct}%` }))} emptyLabel="No leads in this range." />
        </ChartCard>
        <ChartCard title="Lost reasons" subtitle="Leads marked lost in range">
          <BreakdownList rows={d.lostReasons.map((r) => ({ label: LOST_LABEL[r.reason as keyof typeof LOST_LABEL] ?? r.reason, n: r.n }))} emptyLabel="No leads marked lost in range." />
        </ChartCard>
      </Pair>
      <ChartCard title="Renewals by round" subtitle="Plans ending in range, and how many were followed by another" info="Due when a customer's plan has its last delivery day in range; renewed when they have any later order that is not cancelled. Renewal 4 counts every round from the 4th on.">
        <BreakdownList
          rows={d.rounds.map((r) => ({ label: r.round === 4 ? "Renewal 4 or later" : `Renewal ${r.round}`, n: r.due, meta: r.due > 0 ? `${r.renewed} renewed · ${r.ratePct}%` : undefined }))}
          emptyLabel="No renewals due in range."
        />
      </ChartCard>
    </Tab>
  );
}

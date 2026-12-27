import { createFileRoute } from "@tanstack/react-router";
import { BreakdownList } from "../../../../components/analytics/breakdown-list";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { CalendarHeatmap, PartsDonut, TrendLineChart } from "../../../../components/analytics/charts";
import { RankCards } from "../../../../components/analytics/rank-cards";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { shortDate } from "../../../../components/orders/format";
import { StatCards } from "../../../../components/page/stat";
import { bucketDays } from "../../../../lib/analytics/buckets";
import { complaintsAnalyticsFn } from "../../../../lib/analytics/complaints.fns";

export const Route = createFileRoute("/app/staff/analytics/complaints")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => complaintsAnalyticsFn({ data: deps }),
  ...tabStates,
  component: ComplaintsTab,
});

const ticketsHref = (category: string) => `/staff/tickets?tab=all&category=${encodeURIComponent(category)}`;
const TONE: Record<string, "warning" | "success" | "muted"> = { new: "warning", resolved: "success", closed: "muted" };

function ComplaintsTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  const a = d.attention;
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Total complaints", value: d.total, hint: `${d.open} open${d.urgent ? ` · ${d.urgent} high or critical` : ""}`, to: "/app/staff/tickets" },
          { label: "Resolution rate", value: d.resolutionRate == null ? "—" : `${d.resolutionRate}%`, hint: d.resolutionRate == null ? "No complaints in range" : `${d.resolved} resolved or closed` },
          { label: "Avg resolution time", value: d.avgHours == null ? "—" : `${d.avgHours}h`, hint: d.avgHours == null ? "Nothing resolved yet" : "From open to resolved" },
          ...(d.deliveries == null
            ? []
            : [{ label: "Per 100 deliveries", value: d.perHundred ?? "—", hint: d.perHundred == null ? "No deliveries in range yet" : `Against ${d.deliveries} delivery days up to today` }]),
        ]}
      />
      {a.urgent + a.overdue + a.unanswered + a.repeatCustomers > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">Needs attention</h2>
          <StatCards
            items={[
              { label: "High and critical, still open", value: a.urgent, hint: "Not yet resolved", to: "/app/staff/tickets" },
              { label: "Overdue", value: a.overdue, hint: "No activity in 24 hours", to: "/app/staff/tickets" },
              { label: "Never answered", value: a.unanswered, hint: "No staff reply yet", to: "/app/staff/tickets" },
              { label: "Repeat complainers", value: a.repeatCustomers, hint: "Customers complaining more than once" },
            ]}
          />
        </section>
      ) : null}
      <ChartCard title="Complaints per day" subtitle="By the day the ticket was raised">
        <TrendLineChart data={bucketDays<"n">(d.total ? d.days.filter((x) => x.day <= d.today) : [], ["n"], d.from, d.to)} xKey="period" yKey="n" label="Complaints" />
      </ChartCard>
      <Pair>
        <ChartCard title="Complaints calendar" subtitle="Darker is more">
          <CalendarHeatmap from={d.from} to={d.to} today={d.today} label="Complaints" days={d.days.map((x) => ({ date: x.day, value: x.n }))} />
        </ChartCard>
        {d.areas ? (
          <ChartCard title="By area" subtitle="Area of the order the ticket is about">
            <BreakdownList rows={d.areas.map((r) => ({ label: r.label, n: r.n, muted: !r.linked }))} emptyLabel="No complaints in this range." />
          </ChartCard>
        ) : null}
        <ChartCard title="By category" subtitle="Feedback is greyed out; it is not counted as a complaint">
          <BreakdownList rows={d.categories.map((c) => ({ label: c.label, n: c.n, muted: c.muted, href: ticketsHref(c.key) }))} emptyLabel="No complaints in this range." />
        </ChartCard>
        <ChartCard title="By sub-category" subtitle="Top issues across every category">
          <BreakdownList rows={d.subcategories.map((s) => ({ label: s.label, n: s.n, href: ticketsHref(s.category) }))} emptyLabel="No complaints in this range." />
        </ChartCard>
        <ChartCard title="Status">
          <PartsDonut caption="complaints" emptyLabel="No complaints in this range." parts={d.statuses.map((s) => ({ label: s.label, value: s.n, tone: TONE[s.key] }))} />
        </ChartCard>
        {d.plans ? (
          <ChartCard title="By plan" subtitle="Plan of the order the ticket is about">
            <PartsDonut caption="complaints" emptyLabel="No complaints in this range." parts={d.plans.map((p) => ({ label: p.label, value: p.n, tone: p.linked ? undefined : ("muted" as const) }))} />
          </ChartCard>
        ) : null}
      </Pair>
      {d.repeats ? (
        <div id="repeat-customers">
          <ChartCard title="Customers with repeat complaints" subtitle="Top 10 in this range">
            {d.repeats.length ? (
              <RankCards
                cols={5}
                items={d.repeats.map((r, i) => ({ rank: i + 1, title: r.name, value: String(r.n), href: `/staff/customers/${r.id}`, meta: [`Mostly ${r.topCategory}`, `Last ${shortDate(r.lastDay)}`] }))}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">No repeat complaints in this range.</p>
            )}
          </ChartCard>
        </div>
      ) : null}
    </Tab>
  );
}

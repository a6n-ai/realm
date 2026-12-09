import type { ReactNode } from "react";
import Link from "@/lib/web/link";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { BreakdownBarChart, CalendarHeatmap, PartsDonut } from "@/components/dashboard/analytics/charts";
import { RankCards } from "@/components/dashboard/analytics/rank-cards";
import { Badge } from "@/components/reui/badge";
import type {
  complaintsAttention,
  complaintsCalendar,
  complaintsCategories,
  complaintsPlans,
  complaintsRepeats,
  complaintsStatuses,
  complaintsSubcategories,
  complaintsZones,
} from "@/lib/analytics/pages/complaints.page-data";
import { Card, CardContent } from "@foundry/ui/card";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "kpis" | "attention" | "calendar" | "zones" | "categories" | "subcategories" | "statuses" | "plans" | "repeats";

export function ComplaintsFrame({ kpis, attention, calendar, zones, categories, subcategories, statuses, plans, repeats }: Record<Slot, ReactNode>) {
  return (
    <div className="flex flex-col gap-6">
      <AnalyticsIntro description="Tickets raised in this range, and which ones still need a reply." />
      {kpis}
      {attention}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Complaints calendar" subtitle="Complaints per day" info="The day is the last activity time on the ticket, in Toronto time — the same clock as the tickets list. Darker is more.">
          {calendar}
        </ChartCard>
        <ChartCard title="By delivery zone" subtitle="Tickets per zone of the linked order">
          {zones}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="By category" subtitle="Tickets per category" info="Feedback is shown greyed out; it is not counted as a complaint. Select a bar to open those tickets.">
          {categories}
        </ChartCard>
        <ChartCard title="By sub-category" subtitle="Top issues across every category" info="Each bar is a sub-category with its category after the dot. Feedback is left out. Select a bar to open those tickets.">
          {subcategories}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Status">{statuses}</ChartCard>
        <ChartCard title="By plan">{plans}</ChartCard>
      </div>

      <div id="repeat-customers" className="scroll-mt-20">
        <ChartCard title="Customers with repeat complaints" subtitle="Top 10 in this range">
          {repeats}
        </ChartCard>
      </div>
    </div>
  );
}

export function AttentionView({ cards }: { cards: Loaded<typeof complaintsAttention> }) {
  if (!cards) return null;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-semibold">Needs attention</h2>
        <p className="text-muted-foreground text-xs">Complaints that should not wait. Open these first.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.label} href={c.href} className="focus-visible:ring-ring/50 rounded-xl outline-none focus-visible:ring-2">
            <Card className="h-full">
              <CardContent className="flex flex-col gap-2">
                <span className="text-sm font-medium">{c.label}</span>
                <div className="flex items-center gap-2">
                  <span className="text-title-1 font-semibold tabular-nums">{c.n}</span>
                  {c.n > 0 ? <Badge variant={c.tone}>Act now</Badge> : null}
                </div>
                <span className="text-muted-foreground text-xs">{c.hint}</span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function ComplaintCalendarView({ data }: { data: Loaded<typeof complaintsCalendar> }) {
  return <CalendarHeatmap {...data} label="Complaints" />;
}

export function ZonesView({ rows }: { rows: Loaded<typeof complaintsZones> }) {
  return <BreakdownBarChart data={rows} xKey="label" yKey="n" label="Complaints" hrefKey="href" mutedKey="muted" />;
}

export function CategoriesView({ rows }: { rows: Loaded<typeof complaintsCategories> }) {
  return <BreakdownBarChart data={rows} xKey="category" yKey="n" label="Complaints" hrefKey="href" mutedKey="muted" limit={9} />;
}

export function SubcategoriesView({ rows }: { rows: Loaded<typeof complaintsSubcategories> }) {
  return <BreakdownBarChart data={rows} xKey="label" yKey="n" label="Complaints" hrefKey="href" limit={10} />;
}

export function ComplaintStatusesView({ parts }: { parts: Loaded<typeof complaintsStatuses> }) {
  return <PartsDonut caption="Complaints" max={6} emptyLabel="No complaints in this range." parts={parts} />;
}

export function ComplaintPlansView({ parts }: { parts: Loaded<typeof complaintsPlans> }) {
  return <PartsDonut caption="Complaints" max={5} emptyLabel="No complaints in this range." parts={parts} />;
}

export function RepeatsView({ items }: { items: Loaded<typeof complaintsRepeats> }) {
  if (items.length === 0) return <p className="text-muted-foreground py-8 text-center text-sm">No repeat complaints in this range.</p>;
  return <RankCards cols={5} items={items} />;
}

import type { ReactNode } from "react";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { PartsDonut, TreemapChart } from "@/components/dashboard/analytics/charts";
import { Badge } from "@/components/reui/badge";
import type { employeesCards, employeesRevenue, employeesWorkload } from "@/lib/analytics/pages/employees.page-data";
import { Card, CardContent } from "@foundry/ui/card";
import { Skeleton } from "@foundry/ui/skeleton";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "stats" | "cards" | "revenue" | "workload" | "leads" | "tickets" | "table";

export function EmployeesFrame({ stats, cards, revenue, workload, leads, tickets, table }: Record<Slot, ReactNode>) {
  return (
    <div className="flex flex-col gap-6">
      <AnalyticsIntro description="What each rep worked, converted, and closed." />
      {stats}

      <ChartCard title="Reps ranked by revenue" subtitle="Revenue owned, orders, renewals and activity" info="Revenue is net of tax and refunds for orders each rep owns, by payment date. Orders owned are by order date. Renewal rate is the share of those orders with a later plan by the same customer.">
        {cards}
      </ChartCard>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Revenue by rep" subtitle="Net revenue on orders each rep owns" info="Net of tax and refunds, by payment date. Unassigned is revenue on orders with no owner, mostly migrated from the old site.">
          {revenue}
        </ChartCard>
        <ChartCard title="Workload mix" subtitle="Order actions logged by each rep" info="Rows in the order activity log by who logged them, on orders in range.">
          {workload}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Leads worked per rep" subtitle="Inquiries each rep touched">
          {leads}
        </ChartCard>
        <ChartCard title="Tickets resolved per rep" subtitle="Resolved or closed tickets" info="In this range, by resolved date.">
          {tickets}
        </ChartCard>
      </div>

      <ChartCard title="Per-rep breakdown" subtitle="Everything each rep owned and worked" info="Leads by inquiry date, tickets by resolved date, orders by order date, revenue by payment date. Open a count to see those inquiries or tickets.">
        {table}
      </ChartCard>
    </div>
  );
}

export function RepCardsView({ reps }: { reps: Loaded<typeof employeesCards> }) {
  if (reps.length === 0) return <p className="text-muted-foreground py-8 text-center text-sm">No rep activity in this range.</p>;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {reps.map((r, i) => (
        <Card key={i} className="h-full">
          <CardContent className="flex flex-col items-start gap-2">
            <Badge variant="secondary">#{i + 1}</Badge>
            <span className="w-full truncate text-sm font-medium">{r.name}</span>
            <span className="text-title-1 font-semibold tabular-nums">{r.revenue}</span>
            <dl className="text-muted-foreground grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
              <dt>Orders owned</dt><dd className="text-foreground tabular-nums">{r.ordersOwned}</dd>
              <dt>Renewal rate</dt><dd className="text-foreground tabular-nums">{r.renewalRatePct != null ? `${r.renewalRatePct}%` : "—"}</dd>
              <dt>Leads worked / converted</dt><dd className="text-foreground tabular-nums">{r.leadsWorked} / {r.leadsConverted}</dd>
              <dt>Tickets resolved</dt><dd className="text-foreground tabular-nums">{r.ticketsResolved}{r.avgResolutionHours != null ? ` (${r.avgResolutionHours}h)` : ""}</dd>
              <dt>Actions logged</dt><dd className="text-foreground tabular-nums">{r.actions}</dd>
            </dl>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function RepRevenueView({ data }: { data: Loaded<typeof employeesRevenue> }) {
  return <TreemapChart format="currency" data={data} />;
}

type Parts = Loaded<typeof employeesWorkload>;

export function WorkloadView({ parts }: { parts: Parts }) {
  return <PartsDonut caption="Actions" max={5} emptyLabel="No order actions in this range." parts={parts} />;
}

export function RepLeadsView({ parts }: { parts: Parts }) {
  return <PartsDonut caption="Leads" max={5} emptyLabel="No leads worked in this range." parts={parts} />;
}

export function RepTicketsView({ parts }: { parts: Parts }) {
  return <PartsDonut caption="Tickets" max={5} emptyLabel="No tickets resolved in this range." parts={parts} />;
}

export function TableRowsSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

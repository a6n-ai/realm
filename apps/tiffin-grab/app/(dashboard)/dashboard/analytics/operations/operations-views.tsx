import type { ReactNode } from "react";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { BreakdownBarChart, CalendarHeatmap, GaugeChart, PartsDonut } from "@/components/dashboard/analytics/charts";
import type { operationsCalendar, operationsDrivers, operationsSkips, operationsStatuses } from "@/lib/analytics/pages/operations.page-data";
import { DATE_BASIS_LABEL } from "@/lib/analytics/scope-types";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "stats" | "calendar" | "drivers" | "skips" | "statuses";

export function OperationsFrame({ stats, calendar, drivers, skips, statuses }: Record<Slot, ReactNode>) {
  return (
    <div className="flex flex-col gap-6">
      <AnalyticsIntro description="Deliveries by status, and how many stops each driver is carrying." />
      {stats}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Deliveries calendar" subtitle="Deliveries per day" info={`Counted ${DATE_BASIS_LABEL.deliveries}. Hover a day to see scheduled, skipped and cancelled.`}>
          {calendar}
        </ChartCard>
        <ChartCard title="Route load per driver" subtitle="Deliveries synced from OptimoRoute" info={`Counted ${DATE_BASIS_LABEL.deliveries}.`}>
          {drivers}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="What share of deliveries was skipped?" subtitle="Skipped out of all scheduled" info={`Counted ${DATE_BASIS_LABEL.deliveries}.`}>
          {skips}
        </ChartCard>
        <ChartCard title="Delivery status" subtitle="Every delivery in range" info={`Counted ${DATE_BASIS_LABEL.deliveries}.`}>
          {statuses}
        </ChartCard>
      </div>
    </div>
  );
}

// No `today`: deliveries are scheduled ahead, so future days must stay visible.
export function DeliveriesCalendarView({ data }: { data: Loaded<typeof operationsCalendar> }) {
  return <CalendarHeatmap {...data} label="Deliveries" />;
}

export function DriversView({ rows }: { rows: Loaded<typeof operationsDrivers> }) {
  return <BreakdownBarChart data={rows} xKey="driver" yKey="n" label="Stops" />;
}

export function SkipsView({ data }: { data: Loaded<typeof operationsSkips> }) {
  const { skipped, total } = data;
  return (
    <GaugeChart
      caption="skipped"
      value={skipped}
      total={total}
      tone="warning"
      footnote={total > 0 ? `${skipped.toLocaleString()} of ${total.toLocaleString()} deliveries skipped` : undefined}
      rows={[{ label: "Skipped", value: skipped, tone: "warning" }, { label: "Not skipped", value: total - skipped, tone: "muted" }]}
    />
  );
}

export function DeliveryStatusesView({ parts }: { parts: Loaded<typeof operationsStatuses> }) {
  return <PartsDonut caption="Deliveries" max={6} parts={parts} />;
}

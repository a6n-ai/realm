import { createFileRoute } from "@tanstack/react-router";
import { BreakdownList } from "../../../../components/analytics/breakdown-list";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { CalendarHeatmap, GaugeChart, PartsDonut, TrendLineChart } from "../../../../components/analytics/charts";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { StatCards } from "../../../../components/page/stat";
import { bucketDays } from "../../../../lib/analytics/buckets";
import { operationsAnalyticsFn } from "../../../../lib/analytics/operations.fns";

export const Route = createFileRoute("/app/staff/analytics/operations")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => operationsAnalyticsFn({ data: deps }),
  ...tabStates,
  component: OperationsTab,
});

function OperationsTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Total deliveries", value: d.total, hint: "All delivery days in range, any status" },
          { label: "Paused", value: d.paused, hint: "Paused by the customer, staff or a holiday" },
          { label: "Cancelled", value: d.cancelled, hint: "Cancelled before going out" },
          { label: "Paused share", value: d.pausedShare == null ? "—" : `${d.pausedShare}%`, hint: "Paused divided by all delivery days" },
        ]}
      />
      <ChartCard title="Deliveries per day" subtitle="By delivery date, any status">
        <TrendLineChart data={bucketDays<"total">(d.total ? d.days : [], ["total"], d.from, d.to)} xKey="period" yKey="total" label="Deliveries" />
      </ChartCard>
      <Pair>
        <ChartCard title="Deliveries calendar" subtitle="Hover a day to see each status">
          {/* No `today`: deliveries are scheduled ahead, so future days stay visible. */}
          <CalendarHeatmap
            from={d.from}
            to={d.to}
            label="Deliveries"
            days={d.days.map((x) => ({
              date: x.day,
              value: x.total,
              breakdown: [{ label: "Scheduled", value: x.scheduled }, { label: "Paused", value: x.paused }, { label: "Cancelled", value: x.cancelled }],
            }))}
          />
        </ChartCard>
        {d.areas ? (
          <ChartCard title="Stops per area" subtitle="Scheduled deliveries in each area">
            <BreakdownList rows={d.areas} emptyLabel="No stops in this range." />
          </ChartCard>
        ) : null}
        <ChartCard title="What share of deliveries was paused?" subtitle="Paused out of all delivery days">
          <GaugeChart
            caption="paused"
            value={d.paused}
            total={d.total}
            tone="warning"
            rows={[{ label: "Paused", value: d.paused, tone: "warning" }, { label: "Not paused", value: d.total - d.paused, tone: "muted" }]}
          />
        </ChartCard>
        <ChartCard title="Delivery status" subtitle="Every delivery day in range">
          <PartsDonut
            caption="deliveries"
            parts={[
              { label: "Scheduled", value: d.scheduled, tone: "success" },
              { label: "Paused", value: d.paused, tone: "warning" },
              { label: "Cancelled", value: d.cancelled, tone: "destructive" },
            ]}
          />
        </ChartCard>
      </Pair>
    </Tab>
  );
}

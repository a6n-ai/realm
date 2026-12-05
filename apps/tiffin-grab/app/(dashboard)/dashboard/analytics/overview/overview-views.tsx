import type { ReactNode } from "react";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartBoundary } from "@/components/dashboard/analytics/chart-boundary";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { GaugeChart, PartsDonut, SegmentedBar, TrendLineChart } from "@/components/dashboard/analytics/charts";
import { DailyScorecard } from "@/components/dashboard/analytics/daily-scorecard";
import type { overviewCohort, overviewScorecard, overviewStatus, overviewTrend, overviewTrial } from "@/lib/analytics/pages/overview.page-data";
import { DATE_BASIS_LABEL } from "@/lib/analytics/scope-types";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "stats" | "trend" | "cohort" | "trial" | "status" | "scorecard";

export function OverviewFrame({ unit, stats, trend, cohort, trial, status, scorecard }: Record<Slot, ReactNode> & { unit: string }) {
  return (
      <div className="flex flex-col gap-6">
        <AnalyticsIntro description="Sales, profit, customers, and tickets for the selected range." />

        {stats}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
          <ChartCard
            title={`Net revenue by ${unit}`}
            subtitle="Ex tax and surcharge, after refunds" info={`Counted ${DATE_BASIS_LABEL.money}.${unit === "day" ? " Line is the 7-day average." : ""}`}
          >
            {trend}
          </ChartCard>
          <ChartCard
            title="Revenue mix"
            subtitle="Renewals, new plans and trials" info={`Net revenue, counted ${DATE_BASIS_LABEL.money}.`}
          >
            {cohort}
          </ChartCard>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
          <ChartBoundary>
            {trial}
          </ChartBoundary>
          <ChartCard title="Customer status" subtitle="Orders by status" info={`Counted ${DATE_BASIS_LABEL.orders}. Open a status to see those orders.`}>
            {status}
          </ChartCard>
        </div>

        <ChartCard
          title="Day by day"
          subtitle="Each day: revenue, costs and profit" info="Each column is shaded on its own scale. Weekends and days without deliveries are muted. Open a day for the orders behind that day's profit (price / tiffin, food, driver, contribution). Monthly overhead stays on the day total, not on each order."
        >
          {scorecard}
        </ChartCard>
      </div>
  );
}

export function TrendView({ data, daily }: { data: Loaded<typeof overviewTrend>; daily: boolean }) {
  return <TrendLineChart data={data} xKey="period" tipKey="tip" yKey="netSales" label="Net revenue" format="currency" average={daily} />;
}

export function CohortView({ parts }: { parts: Loaded<typeof overviewCohort> }) {
  return <SegmentedBar parts={parts} format="currency" withList />;
}

// Always rendered (empty state when no trial has ended) so the row never appears or vanishes after load.
export function TrialView({ t }: { t: Loaded<typeof overviewTrial> }) {
  const has = t.eligible > 0 && t.conversionRatePct != null;
  return (
    <ChartCard
      title="What share of trials became a plan?"
      subtitle={
        has
          ? `Trials decided in range${t.open > 0 ? ` · ${t.open} still open` : ""}`
          : t.open > 0
            ? `${t.open} still open`
            : "No trials decided in range"
      }
      info={has ? `Converted counts on the day the plan was booked; not converted counts when the ${t.windowDays}-day window closed with no plan.` : undefined}
    >
      <GaugeChart
        caption="converted"
        value={t.converted}
        total={has ? t.eligible : 0}
        tone="success"
        footnote={has ? `${t.converted} of ${t.eligible} trials converted` : undefined}
        rows={[{ label: "Converted", value: t.converted, tone: "success" }, { label: "Not converted", value: t.eligible - t.converted, tone: "muted" }]}
      />
    </ChartCard>
  );
}

export function StatusView({ parts }: { parts: Loaded<typeof overviewStatus> }) {
  return <PartsDonut caption="Orders" max={6} parts={parts} />;
}

export function ScorecardView({ data }: { data: Loaded<typeof overviewScorecard> }) {
  if (!data) return <p className="text-muted-foreground py-8 text-center text-sm">Pick a range up to 3 months to see day by day.</p>;
  return <DailyScorecard rows={data.rows} ordersByDay={data.ordersByDay} />;
}

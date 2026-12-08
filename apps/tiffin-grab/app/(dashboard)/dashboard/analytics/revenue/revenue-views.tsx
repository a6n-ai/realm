import type { ReactNode } from "react";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartBoundary } from "@/components/dashboard/analytics/chart-boundary";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { CalendarHeatmap, GaugeChart, PartsDonut } from "@/components/dashboard/analytics/charts";
import { ManualRefresh } from "@/components/dashboard/analytics/manual-refresh";
import { TotalLine } from "@/components/dashboard/analytics/total-line";
import { StripeMark } from "@/components/payments/stripe-mark";
import type { revenueCalendar, revenueDiscounts, revenueFree, revenueMethods, revenueOwed, revenueStatuses } from "@/lib/analytics/pages/revenue.page-data";
import { DATE_BASIS_LABEL } from "@/lib/analytics/scope-types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@foundry/ui/tabs";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "range" | "kpis" | "trend" | "calendar" | "owed" | "statuses" | "methods" | "discounts" | "free" | "review";

export function RevenueFrame({ unit, range, kpis, trend, calendar, owed, statuses, methods, discounts, free, review }: Record<Slot, ReactNode> & { unit: string }) {
  return (
      <div className="flex flex-col gap-6">
        <AnalyticsIntro
          description="Money kept after refunds, excluding tax and card surcharge, by payment date."
          action={range}
        />

        {kpis}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
          <ChartCard
            title={`Net revenue by ${unit}`}
            subtitle="Ex tax and surcharge, after refunds" info={`Counted ${DATE_BASIS_LABEL.money}.${unit === "day" ? " Line is the 7-day average." : ""}`}
          >
            {trend}
          </ChartCard>
          <ChartCard title="Revenue calendar" subtitle="Net revenue per day" info={`Counted ${DATE_BASIS_LABEL.money}, in Toronto time — capture when present, else created; same clock the payments list shows when opened from here. Darker is more.`}>
            {calendar}
          </ChartCard>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
          <ChartCard
            title="How much is still owed?"
            subtitle="Collected out of everything billed" info="Collected out of collected plus awaiting payment and needs review."
          >
            {owed}
          </ChartCard>
          <ChartCard title="Payments" subtitle="Every payment, by amount" info={`Counted ${DATE_BASIS_LABEL.money}. Methods show net revenue, ex tax & surcharge.`}>
            <Tabs defaultValue="status" className="gap-4">
              <TabsList>
                <TabsTrigger value="status">By status</TabsTrigger>
                <TabsTrigger value="method">By method</TabsTrigger>
              </TabsList>
              <TabsContent value="status">
                {statuses}
              </TabsContent>
              <TabsContent value="method">
                {methods}
              </TabsContent>
            </Tabs>
          </ChartCard>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
          <ChartCard title="Discounts given" subtitle="Across settled orders in this range">
            {discounts}
          </ChartCard>
          <ChartBoundary>
            {free}
          </ChartBoundary>
        </div>

        <ChartBoundary>
          {review}
        </ChartBoundary>
      </div>
  );
}

export function RangeView({ label }: { label: string }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <span className="text-muted-foreground text-xs">{label}</span>
      <ManualRefresh />
    </div>
  );
}

export function CalendarView({ data }: { data: Loaded<typeof revenueCalendar> }) {
  return <CalendarHeatmap {...data} label="Net revenue" format="currency" />;
}

export function OwedView({ data }: { data: Loaded<typeof revenueOwed> }) {
  return (
    <GaugeChart
      format="currency"
      caption="collected"
      value={data.collected}
      total={data.collected + data.owed}
      tone="success"
      rows={[{ label: "Collected", value: data.collected, tone: "success" }, { label: "Still owed", value: data.owed, tone: "warning" }]}
    />
  );
}

export function StatusesView({ parts }: { parts: Loaded<typeof revenueStatuses> }) {
  return <PartsDonut format="currency" caption="Payments" max={7} parts={parts} />;
}

export function MethodsView({ parts }: { parts: Loaded<typeof revenueMethods> }) {
  return <PartsDonut format="currency" caption="Net revenue" parts={parts.map(({ key, ...p }) => ({ ...p, icon: key === "stripe" ? <StripeMark /> : undefined }))} />;
}

export function DiscountsView({ data }: { data: Loaded<typeof revenueDiscounts> }) {
  return (
    <PartsDonut
      format="currency"
      caption="discounts"
      max={5}
      emptyLabel="No discounts in this range."
      footnote={<TotalLine label="Total discounts" value={data.total} />}
      parts={data.parts}
      listParts={data.list.map(({ codes, ...row }) => ({
        ...row,
        tip: codes ? (
          <ul className="flex flex-col gap-1">
            {codes.map((c) => (
              <li key={c.name} className="tabular-nums">
                {c.line}
              </li>
            ))}
          </ul>
        ) : undefined,
      }))}
    />
  );
}

export function FreeView({ data }: { data: Loaded<typeof revenueFree> }) {
  return (
    <ChartCard title="Free tiffins" subtitle={data.subtitle} info={data.info}>
      <PartsDonut caption={data.caption} label={data.label} max={5} emptyLabel="No free tiffins in this range." footnote={<TotalLine label="Total free tiffins" value={data.total} />} parts={data.parts} listParts={data.list} />
    </ChartCard>
  );
}

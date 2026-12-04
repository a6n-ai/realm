import type { ReactNode } from "react";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { BreakdownBarChart, CalendarHeatmap, PartsDonut, TrendLineChart } from "@/components/dashboard/analytics/charts";
import type { customersCalendar, customersCities, customersMix, customersSignups } from "@/lib/analytics/pages/customers.page-data";
import { DATE_BASIS_LABEL } from "@/lib/analytics/scope-types";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "stats" | "signups" | "calendar" | "mix" | "cities";

export function CustomersFrame({ unit, stats, signups, calendar, mix, cities }: Record<Slot, ReactNode> & { unit: string }) {
  return (
    <div className="flex flex-col gap-6">
      <AnalyticsIntro description="Who is subscribed, who is paused, and where new accounts are coming from." />
      {stats}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title={`Signups by ${unit}`} subtitle="New customer accounts created" info={`${unit === "day" ? "Line is the 7-day average. " : ""}With a franchise or filter selected, only accounts with an order in scope are counted.`}>
          {signups}
        </ChartCard>
        <ChartCard title="Signups calendar" subtitle="New accounts per day" info="Each day is the join time in Toronto — the same clock the customers list shows. Darker is more.">
          {calendar}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Subscription status" subtitle="Orders by status" info={`Counted ${DATE_BASIS_LABEL.orders}. Open a status to see those orders.`}>
          {mix}
        </ChartCard>
        <ChartCard title="Top cities" subtitle="Customers by city, top 8 and the rest" info={`Counted ${DATE_BASIS_LABEL.orders}.`}>
          {cities}
        </ChartCard>
      </div>
    </div>
  );
}

export function SignupsView({ data }: { data: Loaded<typeof customersSignups> }) {
  return <TrendLineChart data={data.rows} xKey="period" tipKey="tip" yKey="n" label="New accounts" average={data.daily} />;
}

export function SignupCalendarView({ data }: { data: Loaded<typeof customersCalendar> }) {
  return <CalendarHeatmap {...data} label="New accounts" />;
}

export function MixView({ parts }: { parts: Loaded<typeof customersMix> }) {
  return <PartsDonut caption="Orders" max={6} parts={parts} />;
}

export function CitiesView({ rows }: { rows: Loaded<typeof customersCities> }) {
  return <BreakdownBarChart data={rows} xKey="city" yKey="n" label="Customers" />;
}

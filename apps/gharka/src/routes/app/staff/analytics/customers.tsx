import { createFileRoute } from "@tanstack/react-router";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { BreakdownBarChart, CalendarHeatmap, PartsDonut, TrendLineChart } from "../../../../components/analytics/charts";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { StatCards } from "../../../../components/page/stat";
import { bucketDays, grainFor } from "../../../../lib/analytics/buckets";
import { customersAnalyticsFn } from "../../../../lib/analytics/customers.fns";

export const Route = createFileRoute("/app/staff/analytics/customers")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => customersAnalyticsFn({ data: deps }),
  ...tabStates,
  component: CustomersTab,
});

const STATUS: Record<string, string> = { pending: "Pending", active: "Active", cancelled: "Cancelled", completed: "Completed" };
const UNIT = { daily: "day", weekly: "week", monthly: "month" } as const;

function CustomersTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  const grain = grainFor(d.from, d.to);
  // Days that have not come yet are not zeroes on the trend.
  const signups = d.newCustomers ? bucketDays<"n">(d.signups.filter((s) => s.day <= d.today), ["n"], d.from, d.to) : [];
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Customers", value: d.customers, hint: "With an order placed in range" },
          { label: "Active customers", value: d.active, hint: "Active plan placed or running in range" },
          { label: "Paused customers", value: d.pausedToday, hint: "Active plan with a paused delivery today" },
          { label: "Cancelled orders", value: d.cancelledOrders, hint: "Placed in range" },
        ]}
      />
      <Pair>
        <ChartCard title={`New customers by ${UNIT[grain]}`} subtitle="Customer records created" info={`${grain === "daily" ? "The line is the 7-day average. " : ""}With a plan, size or area filter, only customers with a matching order are counted.`}>
          <TrendLineChart data={signups} xKey="period" yKey="n" label="New customers" average={grain === "daily"} />
        </ChartCard>
        <ChartCard title="New customers calendar" subtitle="New customers per day" info="Days are Dubai days. Darker is more.">
          <CalendarHeatmap from={d.from} to={d.to} today={d.today} days={d.signups.map((s) => ({ date: s.day, value: s.n }))} label="New customers" />
        </ChartCard>
      </Pair>
      <Pair>
        <ChartCard title="Order status" subtitle="Orders placed in range, by status">
          <PartsDonut caption="orders" parts={d.statuses.map((s) => ({ label: STATUS[s.status] ?? s.status, value: s.n }))} />
        </ChartCard>
        <ChartCard title="Top areas" subtitle="Customers by delivery area, top 8 and the rest" info="The area on each order's address; orders placed in range, cancelled left out.">
          <BreakdownBarChart data={d.areas} xKey="area" yKey="n" label="Customers" />
        </ChartCard>
      </Pair>
    </Tab>
  );
}

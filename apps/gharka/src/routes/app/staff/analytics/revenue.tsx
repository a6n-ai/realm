import { createFileRoute } from "@tanstack/react-router";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { CalendarHeatmap, PartsDonut, TrendLineChart } from "../../../../components/analytics/charts";
import { methodLabel } from "../../../../components/analytics/filter-bar";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { LINK } from "../../../../components/link-class";
import { shortDate } from "../../../../components/orders/format";
import { StatCards } from "../../../../components/page/stat";
import { bucketDays } from "../../../../lib/analytics/buckets";
import { revenueAnalyticsFn } from "../../../../lib/analytics/revenue.fns";
import { formatAed } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/analytics/revenue")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => revenueAnalyticsFn({ data: deps }),
  ...tabStates,
  component: RevenueTab,
});

const STATUS: Record<string, string> = { paid: "Paid", pending: "Pending", cancelled: "Cancelled" };

function RevenueTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Net revenue", value: formatAed(d.net), hint: "Ex VAT, after refunds, by payment date" },
          { label: "Net collected", value: formatAed(d.collected), hint: `${formatAed(d.gross)} received, less refunds` },
          { label: "VAT held", value: formatAed(d.tax), hint: "Owed to the government, not revenue" },
          { label: "Refunded", value: formatAed(d.refunds), hint: "On the day of the original payment" },
          { label: "Awaiting payment", value: formatAed(d.pending), hint: `${d.pendingCount} payments not paid yet` },
          { label: "Discounts", value: formatAed(d.discounts), hint: d.discountRate == null ? "No sales in range" : `${d.discountRate}% of the price before discounts` },
          { label: "Avg order value", value: d.avgOrder == null ? "—" : formatAed(d.avgOrder), hint: `${d.orders} paid orders` },
        ]}
      />
      <ChartCard title="Net revenue" subtitle="Ex VAT, after refunds">
        <TrendLineChart data={bucketDays<"net">(d.days.filter((x) => x.day <= d.today), ["net"], d.from, d.to)} xKey="period" yKey="net" label="Net revenue" format="currency" />
      </ChartCard>
      <ChartCard title="Revenue calendar" subtitle="Net revenue per day">
        <CalendarHeatmap from={d.from} to={d.to} today={d.today} days={d.days.map((x) => ({ date: x.day, value: x.net }))} format="currency" />
      </ChartCard>
      <Pair>
        <ChartCard title="How much is still owed?" subtitle="Collected against payments still pending">
          <PartsDonut parts={[{ label: "Collected", value: d.collected, tone: "success" }, { label: "Still owed", value: d.pending, tone: "warning" }]} format="currency" caption="billed" />
        </ChartCard>
        <ChartCard title="Payment methods">
          <PartsDonut parts={d.methods.map((m) => ({ label: methodLabel(m.key), value: m.value }))} format="currency" caption="collected" />
        </ChartCard>
        <ChartCard title="Payments" subtitle="Every payment, by amount">
          <PartsDonut parts={d.statuses.map((s) => ({ label: STATUS[s.key] ?? s.key, value: s.value }))} format="currency" caption="payments" />
        </ChartCard>
        <ChartCard title="Discounts given" subtitle="On orders paid in this range">
          <PartsDonut parts={d.discountParts} format="currency" caption="discounts" />
        </ChartCard>
      </Pair>
      {d.mismatched.length ? (
        <ChartCard title="Needs review" subtitle="Marked paid, but the payments do not add up to the total">
          <ul className="max-h-80 divide-y overflow-auto text-sm">
            {d.mismatched.map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-2 py-2">
                <a href={`/staff/orders/${m.id}`} className={LINK}>{m.name}</a>
                <span className="text-muted-foreground">{shortDate(m.day)}</span>
                <span className="font-mono tabular-nums">{formatAed(m.paid)} of {formatAed(m.total)}</span>
              </li>
            ))}
          </ul>
        </ChartCard>
      ) : null}
    </Tab>
  );
}

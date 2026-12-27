import { createFileRoute } from "@tanstack/react-router";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { PartsDonut, TrendLineChart } from "../../../../components/analytics/charts";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { shortDate } from "../../../../components/orders/format";
import { StatCards } from "../../../../components/page/stat";
import { bucketDays } from "../../../../lib/analytics/buckets";
import { overviewAnalyticsFn } from "../../../../lib/analytics/overview.fns";
import { formatAed } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/analytics/overview")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => overviewAnalyticsFn({ data: deps }),
  ...tabStates,
  component: OverviewTab,
});

function OverviewTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  const r = d.revenue;
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Net revenue", value: formatAed(r.net), hint: "Ex VAT, after refunds, by payment date" },
          { label: "Discounts", value: formatAed(r.discounts), hint: r.discountRate == null ? "No sales in range" : `${r.discountRate}% of the price before discounts` },
          { label: "Net profit", value: formatAed(d.netProfit), hint: "Revenue earned by delivery day, less all costs", to: "/app/staff/analytics/profitability" },
          { label: "Active plans", value: d.activePlans, hint: "Running today" },
          { label: "Customers", value: d.customers, hint: "People with an order in range" },
          { label: "Open tickets", value: d.tickets.open, hint: "Not yet resolved", to: "/app/staff/tickets" },
          { label: "Total tickets", value: d.tickets.total, hint: "Raised in range", to: "/app/staff/tickets" },
        ]}
      />
      <ChartCard title="Net revenue" subtitle="Ex VAT, after refunds">
        <TrendLineChart data={bucketDays<"net">(r.days.filter((x) => x.day <= d.today), ["net"], d.from, d.to)} xKey="period" yKey="net" label="Net revenue" format="currency" />
      </ChartCard>
      <Pair>
        <ChartCard title="Revenue mix" subtitle="New customers and renewals">
          <PartsDonut parts={d.mix} format="currency" caption="revenue" />
        </ChartCard>
        <ChartCard title="Orders by status">
          <PartsDonut parts={d.statuses.map((s) => ({ label: s.status, value: s.n }))} caption="orders" />
        </ChartCard>
      </Pair>
      {d.scorecard ? (
        <ChartCard title="Day by day" subtitle="Revenue received, net profit earned, new orders and deliveries">
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                <tr><th className="py-2 font-normal">Day</th><th className="py-2 text-right font-normal">Revenue</th><th className="py-2 text-right font-normal">Profit</th><th className="py-2 text-right font-normal">New orders</th><th className="py-2 text-right font-normal">Deliveries</th></tr>
              </thead>
              <tbody className="divide-y">
                {d.scorecard.map((s) => (
                  <tr key={s.day}>
                    <td className="py-2">{shortDate(s.day)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatAed(s.net)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatAed(s.profit)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{s.orders}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{s.deliveries}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      ) : null}
    </Tab>
  );
}

import { ToggleGroup, ToggleGroupItem } from "@foundry/ui/toggle-group";
import { createFileRoute } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { ChartEmpty } from "../../../../components/analytics/chart-boundary";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { slotTone } from "../../../../components/analytics/chart-math";
import { HeatmapGrid, PartsDonut, TreemapChart } from "../../../../components/analytics/charts";
import { RankCards } from "../../../../components/analytics/rank-cards";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { StatCards } from "../../../../components/page/stat";
import { productsAnalyticsFn } from "../../../../lib/analytics/products.fns";
import { formatAed } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/analytics/products")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => productsAnalyticsFn({ data: deps }),
  ...tabStates,
  component: ProductsTab,
});

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const daysLabel = (n: number) => plural(n, "day", "days");
const formatOf = (metric: string) => (metric === "revenue" ? ("currency" as const) : ("number" as const));

/** Switches a card between the metrics the server sent; a viewer without payment:read gets only one. */
function Metric<T extends { value: string; label: string }>({ metrics, children }: { metrics: T[]; children: (metric: T) => ReactNode }) {
  const [picked, setPicked] = useState(metrics[0]?.value);
  const metric = metrics.find((m) => m.value === picked) ?? metrics[0];
  if (!metric) return null;
  return (
    <div className="flex flex-col gap-4">
      {metrics.length > 1 ? (
        <ToggleGroup type="single" aria-label="Measure" value={metric.value} onValueChange={(v) => v && setPicked(v)} className="self-start">
          {metrics.map((m) => (
            <ToggleGroupItem key={m.value} value={m.value}>
              {m.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : null}
      {children(metric)}
    </div>
  );
}

function ProductsTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  // The server sends amounts only to a viewer with payment:read.
  const money = d.tiers !== null;
  const orders = d.sales.reduce((s, r) => s + r.orders, 0);
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Tiffins delivered", value: d.tiffins, hint: "Scheduled deliveries in range, up to today" },
          ...(money ? [{ label: "Net revenue per tiffin", value: d.netPerTiffin == null ? "—" : formatAed(d.netPerTiffin), hint: "Net revenue by payment date ÷ tiffins delivered" }] : []),
          { label: "Top meal size", value: d.topSize ?? "—", hint: `${money ? "Most net revenue" : "Most tiffins"}; custom sizes left out` },
          { label: "Customers who picked dishes", value: `${d.pickers} of ${d.customers}`, hint: "Picks on orders placed in range · customers with deliveries in range" },
        ]}
      />
      <Pair>
        <ChartCard title="Sales by plan and size" subtitle="Every meal size by plan" info={money ? "Revenue is net, by payment date; tiffins are by delivery date." : "Tiffins by delivery date."}>
          <Metric metrics={d.trees}>{(m) => <TreemapChart data={m.tree} format={formatOf(m.value)} />}</Metric>
        </ChartCard>
        <ChartCard title="Veg or non-veg?" subtitle={money ? "Net revenue or tiffins delivered" : "Tiffins delivered"} info="Vegetarian-only plans against the others.">
          <Metric metrics={d.diet}>{(m) => <PartsDonut parts={m.parts} format={formatOf(m.value)} />}</Metric>
        </ChartCard>
      </Pair>
      {d.tiers && d.tierByPlan ? (
        <Pair>
          <ChartCard title="Which meal size tier earns the most?" subtitle="Net revenue by size, by payment date">
            <PartsDonut format="currency" parts={d.tiers.map((t) => ({ label: t.tier, value: t.paid, tone: slotTone(t.key, d.tierKeys) }))} />
          </ChartCard>
          <ChartCard title="Which sizes sell in which plan?" subtitle="Net revenue by size and plan">
            <HeatmapGrid {...d.tierByPlan} format="currency" />
          </ChartCard>
        </Pair>
      ) : null}
      <Pair>
        <ChartCard title="How long do they buy for?" subtitle="Orders by plan length" info="Orders placed in range, cancelled left out.">
          <PartsDonut
            caption="orders"
            parts={d.lengths.map((l) => ({ label: daysLabel(l.days), value: l.orders }))}
            listParts={d.lengths.map((l) => ({ label: daysLabel(l.days), value: l.orders, meta: l.revenue == null ? undefined : `${formatAed(l.revenue)} net revenue` }))}
          />
        </ChartCard>
        <ChartCard title="What sells?" subtitle="Meal size and plan length, top 10 by orders" info={`Orders placed in range, cancelled left out.${money ? " Revenue is net, by payment date, so it can include payments on earlier orders." : ""}`}>
          {d.sales.length ? (
            <div className="flex flex-col gap-3">
              <RankCards
                size="sm"
                items={d.sales.slice(0, 10).map((r, i) => ({
                  rank: i + 1,
                  title: `${r.size} · ${daysLabel(r.days)}`,
                  value: plural(r.orders, "order", "orders"),
                  meta: r.revenue == null ? undefined : [`${formatAed(r.revenue)} net revenue`],
                }))}
              />
              <p className="text-xs text-muted-foreground">
                {d.sales.length > 10 ? `${d.sales.length - 10} more products · ` : ""}
                {plural(orders, "order", "orders")} in all
              </p>
            </div>
          ) : (
            <ChartEmpty message="No orders in this range." />
          )}
        </ChartCard>
      </Pair>
      <ChartCard title="Most-picked dishes" subtitle="Share of all dish picks, top 10" info="Picks customers made on orders placed in range. They show what was chosen, not everything served.">
        {d.dishes.length ? (
          <RankCards
            size="sm"
            cols={5}
            items={d.dishes.slice(0, 10).map((r, i) => ({
              rank: i + 1,
              title: r.dish,
              value: plural(r.n, "pick", "picks"),
              meta: [`${Math.round((r.n / d.picks) * 100)}% of picks${r.category ? ` · ${r.category}` : ""}`],
            }))}
          />
        ) : (
          <ChartEmpty message="No dish picks in this range." />
        )}
      </ChartCard>
    </Tab>
  );
}

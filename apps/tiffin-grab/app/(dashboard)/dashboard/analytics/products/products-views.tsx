import type { ReactNode } from "react";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { chartColor } from "@/components/dashboard/analytics/chart-math";
import { HeatmapGrid, PartsDonut, TreemapChart } from "@/components/dashboard/analytics/charts";
import { RankCards } from "@/components/dashboard/analytics/rank-cards";
import { TotalLine } from "@/components/dashboard/analytics/total-line";
import type { productsAddons, productsDishes, productsLengths, productsSales, productsSizes, productsTierByDiet, productsTiers } from "@/lib/analytics/pages/products.page-data";
import { DATE_BASIS_LABEL } from "@/lib/analytics/scope-types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@foundry/ui/tabs";

type Loaded<F extends (...args: never[]) => unknown> = NonNullable<Awaited<ReturnType<F>>>;
type Slot = "context" | "stats" | "sizes" | "tiers" | "tierByDiet" | "split" | "addons" | "lengths" | "sales" | "dishes";

export function ProductsFrame({ finance, context, stats, sizes, tiers, tierByDiet, split, addons, lengths, sales, dishes }: Record<Slot, ReactNode> & { finance: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <AnalyticsIntro description="What sells, in which plan and size, and what customers pick." />
        {context}
      </div>
      {stats}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title="Sales by plan and size" subtitle="Every meal size by plan" info={`Revenue is net, counted ${DATE_BASIS_LABEL.money}; tiffins are scheduled ${DATE_BASIS_LABEL.deliveries}. Custom sizes share one box per plan.`}>
          {sizes}
        </ChartCard>
        {finance ? (
          <ChartCard title="Which meal size tier earns the most?" subtitle="Net revenue by size tier" info={`Counted ${DATE_BASIS_LABEL.money}. Budget, medium, and premium; custom sizes are grouped as Custom.`}>
            {tiers}
          </ChartCard>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        {finance ? (
          <ChartCard title="Which sizes sell in which diet?" subtitle="Net revenue by size tier and plan" info={`Counted ${DATE_BASIS_LABEL.money}. Custom sizes are grouped as Custom.`}>
            {tierByDiet}
          </ChartCard>
        ) : null}
        <ChartCard title="Veg or non-veg?" subtitle="Net revenue or tiffins delivered" info="Plans compared by net revenue or by tiffins delivered. Custom sizes are included.">
          {split}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        {finance ? (
          <>
            <ChartCard title="Add-ons sold" subtitle="Add-on sales, top four and the rest" info={`Pre-tax line amount saved on each order, orders ${DATE_BASIS_LABEL.orders}; cancelled orders left out. The list shows quantity sold.`}>
              {addons}
            </ChartCard>
            <ChartCard title="How long do they buy for?" subtitle="Orders by plan length" info={`Orders ${DATE_BASIS_LABEL.orders}, cancelled orders left out. The list shows net revenue ${DATE_BASIS_LABEL.money} for each length.`}>
              {lengths}
            </ChartCard>
          </>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard
          title="What sells?"
          subtitle="Meal size and plan length, top 10 by orders"
          info={`Orders ${DATE_BASIS_LABEL.orders}, cancelled orders left out.${finance ? ` Revenue is net, ${DATE_BASIS_LABEL.money}, for the same size and length, so it can include payments on orders placed outside the range.` : ""}`}
        >
          {sales}
        </ChartCard>
        <ChartCard title="Most-picked dishes" subtitle="Share of all dish picks, top 10" info={`On orders ${DATE_BASIS_LABEL.orders}. Dot colour is the dish's plan.`}>
          {dishes}
        </ChartCard>
      </div>
    </div>
  );
}

export function ContextLine({ text }: { text: string }) {
  return <p className="text-muted-foreground text-sm">{text}</p>;
}

type Metrics = Loaded<typeof productsSizes>;
const format = (value: Metrics[number]["value"]) => (value === "revenue" ? "currency" : "number");

/** Same tab toggle as the Revenue page. */
function MetricTabs({ metrics, render }: { metrics: Metrics; render: (metric: Metrics[number]) => ReactNode }) {
  return (
    <Tabs defaultValue={metrics[0]?.value} className="gap-4">
      <TabsList>
        {metrics.map((m) => (
          <TabsTrigger key={m.value} value={m.value}>
            {m.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {metrics.map((m) => (
        <TabsContent key={m.value} value={m.value}>
          {render(m)}
        </TabsContent>
      ))}
    </Tabs>
  );
}

export function SizeTreemapView({ metrics }: { metrics: Metrics }) {
  return <MetricTabs metrics={metrics} render={(m) => <TreemapChart data={m.tree} format={format(m.value)} />} />;
}

export function PlanSplitView({ metrics }: { metrics: Metrics }) {
  return <MetricTabs metrics={metrics} render={(m) => <PartsDonut format={format(m.value)} parts={m.tree.map((g) => ({ label: g.name, value: g.children.reduce((s, c) => s + c.value, 0) }))} />} />;
}

export function TiersView({ parts }: { parts: Loaded<typeof productsTiers> | null }) {
  return parts ? <PartsDonut format="currency" parts={parts} /> : null;
}

export function TierByDietView({ data }: { data: Loaded<typeof productsTierByDiet> | null }) {
  return data ? <HeatmapGrid {...data} format="currency" /> : null;
}

export function AddonsView({ data }: { data: Loaded<typeof productsAddons> | null }) {
  return data ? <PartsDonut format="currency" max={5} parts={data.parts} listParts={data.list} /> : null;
}

export function LengthsView({ data }: { data: Loaded<typeof productsLengths> | null }) {
  return data ? <PartsDonut parts={data.parts} listParts={data.list} /> : null;
}

const nothing = (text: string) => <p className="text-muted-foreground py-8 text-center text-sm">{text}</p>;

export function SalesView({ data }: { data: Loaded<typeof productsSales> | null }) {
  if (!data) return nothing("No orders in this range.");
  return (
    <div className="flex flex-col gap-3">
      <RankCards size="sm" items={data.items} />
      {data.more > 0 ? <p className="text-muted-foreground text-xs">Other · {data.more} more products</p> : null}
      <TotalLine label="Total" value={data.total} />
    </div>
  );
}

export function DishesView({ data }: { data: Loaded<typeof productsDishes> | null }) {
  if (!data) return nothing("No dish picks in this range.");
  return (
    <div className="flex flex-col gap-3">
      {data.plans.length > 1 ? (
        <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {data.plans.map((name, i) => (
            <li key={name} className="flex items-center gap-1.5">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: chartColor(i) }} />
              {name}
            </li>
          ))}
        </ul>
      ) : null}
      <RankCards size="sm" items={data.items.map(({ plan, ...item }) => ({ ...item, dot: chartColor(plan) }))} />
      {data.more > 0 ? <p className="text-muted-foreground text-xs">Other · {data.more} more dishes</p> : null}
    </div>
  );
}

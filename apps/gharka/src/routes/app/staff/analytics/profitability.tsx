import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { Note } from "@foundry/ui/admin/note";
import { Select } from "@foundry/ui/admin/select";
import { showError, toast } from "@foundry/ui/admin/toast";
import { addDaysIso } from "@foundry/commons/util/dates";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { ChartEmpty } from "../../../../components/analytics/chart-boundary";
import { DivergingBarChart, WaterfallChart } from "../../../../components/analytics/charts";
import { Tab, tabStates } from "../../../../components/analytics/tab";
import { Field } from "../../../../components/customers/forms";
import { LINK } from "../../../../components/link-class";
import { shortDate } from "../../../../components/orders/format";
import { StatCards } from "../../../../components/page/stat";
import { bucketDays, grainFor } from "../../../../lib/analytics/buckets";
import type { OrderWeek } from "../../../../lib/analytics/profitability";
import { profitabilityAnalyticsFn, saveMonthlyCostsFn } from "../../../../lib/analytics/profitability.fns";
import type { MonthlyCosts } from "../../../../lib/analytics/profitability-schemas";
import { errorText } from "../../../../lib/error-copy";
import { formatAed } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/analytics/profitability")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => profitabilityAnalyticsFn({ data: deps }),
  ...tabStates,
  component: ProfitabilityTab,
});

const PERIOD = { daily: "day", weekly: "week", monthly: "month" } as const;
const TH = "py-2 pl-4 text-right font-normal first:pl-0 first:text-left";
const TD = "py-2 pl-4 text-right font-mono tabular-nums first:pl-0 first:text-left first:font-sans";

function ProfitabilityTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  const { kpis: k } = d;
  const grain = grainFor(d.from, d.to);
  const periods = bucketDays<"deliveries" | "revenue" | "costs" | "profit">(d.days, ["deliveries", "revenue", "costs", "profit"], d.from, d.to);
  const { noRecipe, noDish } = d.warnings;
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Revenue earned", value: formatAed(k.revenue), hint: `Paid deliveries to date, ex VAT. Discounts given: ${formatAed(k.discounts)}` },
          { label: "Not paid yet", value: formatAed(k.unpaid), hint: "Delivered but unpaid or refunded, not in profit" },
          { label: "Total costs", value: formatAed(k.costs), hint: `${formatAed(k.food)} of it food` },
          { label: "Net profit", value: formatAed(k.profit), hint: d.filtered ? "Monthly costs are not split by your filters" : "Revenue earned less all costs" },
          { label: "Profit margin", value: k.marginPct == null ? "—" : `${k.marginPct}%`, hint: "Net profit over revenue earned" },
          { label: "Profit per delivery", value: k.perDelivery == null ? "—" : formatAed(k.perDelivery), hint: `${k.deliveries} deliveries, one per customer per day` },
        ]}
      />
      {noRecipe.length ? (
        <Note variant="warning" fill>
          Food cost is missing where a dish has no recipe: {noRecipe.map((r) => `${r.name} (${r.meals} ${r.meals === 1 ? "meal" : "meals"})`).join(", ")}.{" "}
          <a href="/staff/kitchen/catalog/dishes" className={LINK}>Open dishes</a>
        </Note>
      ) : null}
      {noDish ? (
        <Note variant="warning" fill>
          {noDish} {noDish === 1 ? "meal has" : "meals have"} no food cost: no released menu or meal size says what was cooked.
        </Note>
      ) : null}
      <ChartCard title={`Profit by ${PERIOD[grain]}`} subtitle="Earned revenue less costs, not cash">
        <DivergingBarChart data={periods} xKey="period" yKey="profit" label="Profit" format="currency" />
      </ChartCard>
      <ChartCard title="Where the money goes" subtitle="List price, less discounts and unpaid value, then each cost down to net profit">
        <WaterfallChart format="currency" {...d.waterfall} />
      </ChartCard>
      <ChartCard title={`${PERIOD[grain][0]!.toUpperCase()}${PERIOD[grain].slice(1)} by ${PERIOD[grain]}`}>
        {periods.length ? (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
                <tr>
                  <th className={TH}>Period</th>
                  <th className={TH}>Deliveries</th>
                  <th className={TH}>Revenue</th>
                  <th className={TH}>Costs</th>
                  <th className={TH}>Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {[...periods].reverse().map((p) => (
                  <tr key={p.period}>
                    <td className={TD}>{p.period}</td>
                    <td className={TD}>{Math.round(p.deliveries)}</td>
                    <td className={TD}>{formatAed(p.revenue)}</td>
                    <td className={TD}>{formatAed(p.costs)}</td>
                    <td className={`${TD} ${p.profit < 0 ? "text-destructive" : ""}`}>{formatAed(p.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ChartEmpty message="No days to count yet in this range." />
        )}
      </ChartCard>
      <ChartCard title="Orders by week" subtitle="Revenue less food, packaging, delivery and labour. Losing orders first">
        <OrderWeeks weeks={d.weeks} from={d.from} to={d.to < d.today ? d.to : d.today} canOpen={d.canOpenOrders} />
      </ChartCard>
      <ChartCard title="Monthly costs" subtitle="Spread evenly over every day of the month">
        <MonthlyCostsForm key={JSON.stringify(d.monthly)} current={d.monthly} canEdit={d.canEdit} />
      </ChartCard>
    </Tab>
  );
}

function OrderWeeks({ weeks, from, to, canOpen }: { weeks: OrderWeek[]; from: string; to: string; canOpen: boolean }) {
  const [picked, setPicked] = useState("");
  const week = weeks.find((w) => w.week === picked) ?? weeks.at(-1);
  if (!week) return <ChartEmpty message="No deliveries in this range." />;
  // A week's label stays inside the range: the days outside it are not in its numbers.
  const label = (w: OrderWeek) => {
    const sunday = addDaysIso(w.week, 6);
    return `${shortDate(w.week < from ? from : w.week)} to ${shortDate(sunday > to ? to : sunday)}`;
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select aria-label="Week" value={week.week} onChange={(v) => setPicked(String(v))}>
          {[...weeks].reverse().map((w) => (
            <option key={w.week} value={w.week}>
              {label(w)}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted-foreground tabular-nums">
          {week.orders} {week.orders === 1 ? "order" : "orders"} · {week.deliveries} deliveries · Revenue {formatAed(week.revenue)} · Costs {formatAed(week.costs)} · Gross profit {formatAed(week.profit)}
        </p>
      </div>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
            <tr>
              <th className={TH}>Order</th>
              <th className={TH}>Days</th>
              <th className={TH}>Revenue</th>
              <th className={TH}>Costs</th>
              <th className={TH}>Gross profit</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {week.rows.map((o) => (
              <tr key={o.orderId}>
                <td className={TD}>{canOpen ? <a href={`/staff/orders/${o.orderId}`} className={LINK}>{o.name ?? o.orderId}</a> : (o.name ?? o.orderId)}</td>
                <td className={TD}>{o.deliveries}</td>
                <td className={TD}>{formatAed(o.revenue)}</td>
                <td className={TD}>{formatAed(o.costs)}</td>
                <td className={`${TD} ${o.profit < 0 ? "text-destructive" : ""}`}>{formatAed(o.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {week.orders > week.rows.length ? (
        <p className="text-xs text-muted-foreground">Showing the {week.rows.length} least profitable of {week.orders} orders. The totals cover all of them.</p>
      ) : null}
    </div>
  );
}

const FIELDS: { key: keyof MonthlyCosts; label: string }[] = [
  { key: "marketingPerMonth", label: "Marketing, AED" },
  { key: "salariesPerMonth", label: "Salaries, AED" },
  { key: "otherPerMonth", label: "Other, AED" },
];

function MonthlyCostsForm({ current, canEdit }: { current: MonthlyCosts; canEdit: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.key, String(current[f.key])])) as Record<keyof MonthlyCosts, string>);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      await saveMonthlyCostsFn({ data: Object.fromEntries(FIELDS.map((f) => [f.key, Number(values[f.key])])) as MonthlyCosts });
      toast.success("Monthly costs saved");
      await router.invalidate();
    } catch (err) {
      showError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {FIELDS.map((f) => (
          <Field key={f.key} id={f.key} label={f.label}>
            <Input id={f.key} type="number" min={0} step="0.01" required disabled={!canEdit} value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
          </Field>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Packaging, delivery and labour per delivery are set in <a href="/staff/settings/kitchen" className={LINK}>Settings &gt; Kitchen</a>.
        {canEdit ? "" : " Changing costs needs permission to update settings."}
      </p>
      {canEdit ? (
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save monthly costs"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

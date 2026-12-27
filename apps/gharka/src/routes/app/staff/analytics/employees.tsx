import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import { createFileRoute } from "@tanstack/react-router";
import { ChartCard } from "../../../../components/analytics/chart-card";
import { slotTone, TONE_COLOR } from "../../../../components/analytics/chart-math";
import { PartsDonut, TreemapChart } from "../../../../components/analytics/charts";
import { RankCards } from "../../../../components/analytics/rank-cards";
import { Pair, Tab, tabStates } from "../../../../components/analytics/tab";
import { StatCards } from "../../../../components/page/stat";
import { employeesAnalyticsFn } from "../../../../lib/analytics/employees.fns";
import { formatAed } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/analytics/employees")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => employeesAnalyticsFn({ data: deps }),
  ...tabStates,
  component: EmployeesTab,
});

const percent = (v: number | null) => (v == null ? "—" : `${v}%`);

function EmployeesTab() {
  const d = Route.useLoaderData();
  if (!d) return <Tab denied />;
  const { rows, leads, tickets } = d;
  // A rep keeps one colour in every chart: their rank by revenue owned.
  const ids = rows.map((r) => r.id);
  const color = (id: string) => TONE_COLOR[slotTone(id, ids) as keyof typeof TONE_COLOR];
  const parts = (value: (r: (typeof rows)[number]) => number) => rows.map((r) => ({ label: r.name, value: value(r), tone: slotTone(r.id, ids) }));
  return (
    <Tab>
      <StatCards
        items={[
          { label: "Active reps", value: rows.length, hint: "Staff with anything to show in range" },
          { label: "Revenue owned", value: formatAed(d.revenue), hint: `${formatAed(d.unassigned)} unassigned · ex VAT, by payment date` },
          ...(leads ? [{ label: "Lead conversion", value: percent(leads.rate), hint: `${leads.converted} converted of ${leads.worked} leads` }] : []),
          ...(tickets ? [{ label: "Avg resolution", value: tickets.avgHours == null ? "—" : `${tickets.avgHours}h`, hint: `${tickets.resolved} tickets resolved or closed` }] : []),
        ]}
      />
      <ChartCard title="Reps ranked by revenue" subtitle="Net revenue on orders each rep owns">
        {rows.length ? (
          <RankCards
            cols={4}
            items={rows.slice(0, 12).map((r, i) => ({
              rank: i + 1,
              title: r.name,
              value: formatAed(r.revenue),
              meta: [
                `${r.orders} orders · renewal rate ${percent(r.renewalRate)}`,
                ...(r.leadsWorked == null ? [] : [`${r.leadsWorked} leads, ${r.leadsConverted} converted`]),
                ...(r.ticketsResolved == null ? [] : [`${r.ticketsResolved} tickets resolved`]),
                `${r.actions} order actions`,
              ],
            }))}
          />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">No rep activity in this range.</p>
        )}
      </ChartCard>
      <Pair>
        <ChartCard title="Revenue by rep" subtitle="Unassigned is revenue on orders with no owner">
          <TreemapChart
            format="currency"
            data={[
              ...rows.filter((r) => r.revenue > 0).map((r) => ({ name: r.name, children: [{ name: r.name, value: r.revenue, color: color(r.id) }] })),
              ...(d.unassigned > 0 ? [{ name: "Unassigned", children: [{ name: "Unassigned", value: d.unassigned, color: TONE_COLOR.muted }] }] : []),
            ]}
          />
        </ChartCard>
        <ChartCard title="Workload mix" subtitle="Order actions logged by each rep">
          <PartsDonut caption="actions" max={5} emptyLabel="No order actions in this range." parts={parts((r) => r.actions)} />
        </ChartCard>
        {leads ? (
          <ChartCard title="Leads worked per rep" subtitle="Leads each rep owns. The area filter does not apply to leads">
            <PartsDonut caption="leads" max={5} emptyLabel="No leads worked in this range." parts={parts((r) => r.leadsWorked ?? 0)} />
          </ChartCard>
        ) : null}
        {tickets ? (
          <ChartCard title="Tickets resolved per rep" subtitle="By the day each was resolved or closed">
            <PartsDonut caption="tickets" max={5} emptyLabel="No tickets resolved in this range." parts={parts((r) => r.ticketsResolved ?? 0)} />
          </ChartCard>
        ) : null}
      </Pair>
      {rows.length ? (
        <ChartCard title="Per-rep breakdown" subtitle="Leads and orders by the day made, tickets by the day resolved, revenue by payment date">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Rep</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Renewals</TableHead>
                  <TableHead className="text-right">Renewal rate</TableHead>
                  {leads ? <TableHead className="text-right">Leads</TableHead> : null}
                  {leads ? <TableHead className="text-right">Converted</TableHead> : null}
                  {tickets ? <TableHead className="text-right">Tickets resolved</TableHead> : null}
                  {tickets ? <TableHead className="text-right">Avg resolution</TableHead> : null}
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatAed(r.revenue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.orders}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.renewals}</TableCell>
                    <TableCell className="text-right tabular-nums">{percent(r.renewalRate)}</TableCell>
                    {leads ? <TableCell className="text-right tabular-nums">{r.leadsWorked}</TableCell> : null}
                    {leads ? <TableCell className="text-right tabular-nums">{r.leadsConverted}</TableCell> : null}
                    {tickets ? <TableCell className="text-right tabular-nums">{r.ticketsResolved}</TableCell> : null}
                    {tickets ? <TableCell className="text-right tabular-nums">{r.avgHours == null ? "—" : `${r.avgHours}h`}</TableCell> : null}
                    <TableCell className="text-right tabular-nums">{r.actions}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </ChartCard>
      ) : null}
    </Tab>
  );
}

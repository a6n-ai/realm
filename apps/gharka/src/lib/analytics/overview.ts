import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { dubaiDay, paidRows, aed } from "./money";
import { profitabilityReport } from "./profitability";
import { revenueReport } from "./revenue";
import { orderFilter, ticketOrderFilter, type Scope } from "./scope";

export async function overviewReport(db: CrmDb, org: string, scope: Scope) {
  const inRange = sql`o.created_at >= ${scope.fromMs} AND o.created_at <= ${scope.toMs}`;
  const [revenue, profit, [active], [customers], [tickets], mix, statuses, orderDays, deliveryDays] = await Promise.all([
    revenueReport(db, org, scope),
    profitabilityReport(db, org, scope, { names: false }),
    db.all<{ n: number }>(sql`SELECT count(*) AS n FROM orders o WHERE o.organization_id = ${org} AND o.status = 'active'${orderFilter(scope)}
      -- The Orders list's "Active": first live day passed, last one still to come.
      AND (SELECT min(dl.date) <= ${scope.today} AND max(dl.date) >= ${scope.today} FROM deliveries dl
        WHERE dl.organization_id = o.organization_id AND dl.order_id = o.id AND dl.status = 'scheduled')`),
    db.all<{ n: number }>(sql`SELECT count(DISTINCT o.customer_id) AS n FROM orders o WHERE o.organization_id = ${org} AND o.status != 'cancelled' AND ${inRange}${orderFilter(scope)}`),
    db.all<{ total: number; open: number }>(sql`SELECT count(*) AS total, count(CASE WHEN status NOT IN ('resolved', 'closed') THEN 1 END) AS open
      FROM tickets t WHERE t.organization_id = ${org} AND t.created_at >= ${scope.fromMs} AND t.created_at <= ${scope.toMs}${ticketOrderFilter(scope, org, "t")}`),
    // Renewal: money on an order whose customer had an earlier order that was not cancelled.
    db.all<{ renewal: number; fils: number }>(sql`SELECT EXISTS (SELECT 1 FROM orders e JOIN orders me ON me.id = r.order_id
          WHERE e.organization_id = ${org} AND e.customer_id = r.customer_id AND e.status != 'cancelled' AND e.created_at < me.created_at) AS renewal,
        sum(r.net) AS fils FROM (${paidRows(org, scope)}) r GROUP BY renewal`),
    db.all<{ status: string; n: number }>(sql`SELECT o.status, count(*) AS n FROM orders o WHERE o.organization_id = ${org} AND ${inRange}${orderFilter(scope)} GROUP BY o.status ORDER BY n DESC`),
    db.all<{ day: string; n: number }>(sql`SELECT ${dubaiDay(sql`o.created_at`)} AS day, count(*) AS n FROM orders o WHERE o.organization_id = ${org} AND ${inRange}${orderFilter(scope)} GROUP BY day`),
    db.all<{ day: string; n: number }>(sql`SELECT dl.date AS day, count(*) AS n FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
      WHERE dl.organization_id = ${org} AND dl.status = 'scheduled' AND dl.date >= ${scope.from} AND dl.date <= ${scope.to}${orderFilter(scope)} GROUP BY dl.date`),
  ]);
  const orders = new Map(orderDays.map((r) => [r.day, r.n]));
  const deliveries = new Map(deliveryDays.map((r) => [r.day, r.n]));
  const profits = new Map(profit.days.map((d) => [d.day, d.profit]));
  return {
    revenue,
    netProfit: profit.kpis.profit,
    activePlans: active!.n,
    customers: customers!.n,
    tickets: tickets!,
    mix: [
      { label: "New customers", value: aed(mix.find((m) => !m.renewal)?.fils ?? 0) },
      { label: "Renewals", value: aed(mix.find((m) => m.renewal)?.fils ?? 0) },
    ],
    statuses,
    // Up to two months is shown day by day; a longer range is too long to read.
    scorecard: revenue.days.length <= 62
      ? revenue.days.filter((d) => d.day <= scope.today).map((d) => ({ day: d.day, net: d.net, profit: profits.get(d.day) ?? 0, orders: orders.get(d.day) ?? 0, deliveries: deliveries.get(d.day) ?? 0 })).reverse()
      : null,
  };
}

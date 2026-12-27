import { eachDate } from "@foundry/commons/util/dates";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { dubaiDay } from "./money";
import { isoDay, orderFilter, type Scope } from "./scope";

export async function customersReport(db: CrmDb, org: string, scope: Scope, now = Date.now()) {
  const filter = orderFilter(scope);
  const created = sql`o.organization_id = ${org} AND o.created_at >= ${scope.fromMs} AND o.created_at <= ${scope.toMs}${filter}`;
  const today = isoDay(now);
  // With a filter on, a new customer counts only if they have an order that matches it.
  const matching = scope.plan || scope.size || scope.area
    ? sql` AND EXISTS (SELECT 1 FROM orders o WHERE o.organization_id = ${org} AND o.customer_id = c.id${filter})`
    : sql``;

  const [[counts], [active], [paused], signupRows, statuses, areas] = await Promise.all([
    db.all<{ customers: number; cancelled: number }>(sql`SELECT count(DISTINCT CASE WHEN o.status != 'cancelled' THEN o.customer_id END) AS customers,
        count(CASE WHEN o.status = 'cancelled' THEN 1 END) AS cancelled FROM orders o WHERE ${created}`),
    // Booked in range, or booked earlier with deliveries still running in it.
    db.all<{ n: number }>(sql`SELECT count(DISTINCT o.customer_id) AS n FROM orders o WHERE o.organization_id = ${org} AND o.status = 'active'${filter}
      AND ((o.created_at >= ${scope.fromMs} AND o.created_at <= ${scope.toMs}) OR (o.start_date <= ${scope.to}
        AND EXISTS (SELECT 1 FROM deliveries dl WHERE dl.order_id = o.id AND dl.organization_id = o.organization_id AND dl.status != 'cancelled' AND dl.date >= ${scope.from})))`),
    db.all<{ n: number }>(sql`SELECT count(DISTINCT o.customer_id) AS n FROM orders o WHERE o.organization_id = ${org} AND o.status = 'active'${filter}
      AND EXISTS (SELECT 1 FROM deliveries dl WHERE dl.order_id = o.id AND dl.organization_id = o.organization_id AND dl.status = 'paused' AND dl.date = ${today})`),
    db.all<{ day: string; n: number }>(sql`SELECT ${dubaiDay(sql`c.created_at`)} AS day, count(*) AS n FROM customers c
      WHERE c.organization_id = ${org} AND c.created_at >= ${scope.fromMs} AND c.created_at <= ${scope.toMs}${matching} GROUP BY day`),
    db.all<{ status: string; n: number }>(sql`SELECT o.status, count(*) AS n FROM orders o WHERE ${created} GROUP BY o.status ORDER BY n DESC, o.status`),
    db.all<{ area: string; n: number }>(sql`SELECT min(trim(a.area)) || ', ' || a.emirate AS area, count(DISTINCT o.customer_id) AS n FROM orders o
      JOIN customer_addresses a ON a.id = o.address_id AND a.organization_id = o.organization_id
      WHERE ${created} AND o.status != 'cancelled' GROUP BY a.emirate, lower(trim(a.area)) ORDER BY n DESC, area`),
  ]);

  const byDay = new Map(signupRows.map((r) => [r.day, r.n]));
  return {
    customers: counts!.customers,
    active: active!.n,
    pausedToday: paused!.n,
    cancelledOrders: counts!.cancelled,
    newCustomers: signupRows.reduce((s, r) => s + r.n, 0),
    signups: [...eachDate(scope.from, scope.to)].map((day) => ({ day, n: byDay.get(day) ?? 0 })),
    statuses,
    areas,
  };
}

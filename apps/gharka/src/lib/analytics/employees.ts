import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Permission } from "../auth/permissions";
import { aed, paidRows } from "./money";
import { orderFilter, type Scope } from "./scope";

const HOUR_MS = 3_600_000;
const hours = (ms: number) => Math.round((ms / HOUR_MS) * 10) / 10;
const pct = (part: number, of: number) => (of ? Math.round((part / of) * 1000) / 10 : null);

/**
 * One row per staff member: what they own (orders, money, leads, tickets) and the order actions they logged.
 * Lead and ticket figures are null, and not queried, without their permissions.
 */
export async function employeesReport(db: CrmDb, org: string, scope: Scope, permissions: readonly Permission[]) {
  const inRange = (column: string) => sql`${sql.raw(column)} >= ${scope.fromMs} AND ${sql.raw(column)} <= ${scope.toMs}`;
  const picked = scope.plan || scope.size || scope.area;
  // A payment-method filter left in the URL by the Revenue tab is not offered here.
  const money = paidRows(org, { ...scope, method: undefined });
  const [staff, revenue, orders, actions, leads, tickets] = await Promise.all([
    // Members, and former members who still own something. A customer is neither.
    db.all<{ id: string; name: string }>(sql`SELECT u.id, coalesce(nullif(trim(u.name), ''), u.email) AS name FROM users u WHERE u.id IN (
        SELECT user_id FROM members WHERE organization_id = ${org}
        UNION SELECT owner_id FROM orders WHERE organization_id = ${org}
        UNION SELECT owner_id FROM inquiries WHERE organization_id = ${org}
        UNION SELECT owner_id FROM tickets WHERE organization_id = ${org})`),
    db.all<{ id: string | null; fils: number }>(sql`SELECT owner_id AS id, sum(net) AS fils FROM (${money}) GROUP BY owner_id`),
    // Renewed: the customer has any later order that is not cancelled.
    db.all<{ id: string; n: number; live: number; renewed: number }>(sql`SELECT o.owner_id AS id, count(*) AS n,
        count(CASE WHEN o.status != 'cancelled' THEN 1 END) AS live,
        count(CASE WHEN o.status != 'cancelled' AND EXISTS (SELECT 1 FROM orders l WHERE l.organization_id = o.organization_id
          AND l.customer_id = o.customer_id AND l.status != 'cancelled' AND l.created_at > o.created_at) THEN 1 END) AS renewed
      FROM orders o WHERE o.organization_id = ${org} AND o.owner_id IS NOT NULL AND ${inRange("o.created_at")}${orderFilter(scope)}
      GROUP BY o.owner_id`),
    db.all<{ id: string; n: number }>(sql`SELECT a.created_by AS id, count(*) AS n FROM order_activity a
      JOIN orders o ON o.id = a.order_id AND o.organization_id = a.organization_id
      WHERE a.organization_id = ${org} AND a.created_by IS NOT NULL AND ${inRange("a.created_at")}${orderFilter(scope)}
      GROUP BY a.created_by`),
    // A lead has a wanted plan and size but no address, so the area filter does not narrow leads.
    permissions.includes("inquiry:read")
      ? db.all<{ id: string; worked: number; converted: number }>(sql`SELECT owner_id AS id, count(*) AS worked,
          count(CASE WHEN stage = 'converted' THEN 1 END) AS converted
        FROM inquiries WHERE organization_id = ${org} AND owner_id IS NOT NULL AND ${inRange("created_at")}${scope.plan ? sql` AND plan_interest = ${scope.plan}` : sql``}${scope.size ? sql` AND tier_interest = ${scope.size}` : sql``}
        GROUP BY owner_id`)
      : Promise.resolve(null),
    // Resolved or closed in range. Under a plan, size or area filter, only tickets about a matching order.
    permissions.includes("ticket:read")
      ? db.all<{ id: string; n: number; timed: number; ms: number | null }>(sql`SELECT t.owner_id AS id, count(*) AS n, count(t.closed_at) AS timed, sum(t.closed_at - t.created_at) AS ms
        FROM tickets t WHERE t.organization_id = ${org} AND t.owner_id IS NOT NULL AND t.status IN ('resolved', 'closed') AND ${inRange("t.closed_at")}
        ${picked ? sql`AND t.order_id IN (SELECT o.id FROM orders o WHERE o.organization_id = ${org}${orderFilter(scope)})` : sql``}
        GROUP BY t.owner_id`)
      : Promise.resolve(null),
  ]);

  const money_ = new Map(revenue.map((r) => [r.id, r.fils]));
  const owned = new Map(orders.map((r) => [r.id, r]));
  const acted = new Map(actions.map((r) => [r.id, r.n]));
  const led = new Map(leads?.map((r) => [r.id, r]));
  const solved = new Map(tickets?.map((r) => [r.id, r]));
  const rows = staff
    .map(({ id, name }) => {
      const o = owned.get(id);
      const l = led.get(id);
      const t = solved.get(id);
      return {
        id,
        name,
        revenue: aed(money_.get(id) ?? 0),
        orders: o?.n ?? 0,
        renewals: o?.renewed ?? 0,
        renewalRate: pct(o?.renewed ?? 0, o?.live ?? 0),
        actions: acted.get(id) ?? 0,
        leadsWorked: leads ? (l?.worked ?? 0) : null,
        leadsConverted: leads ? (l?.converted ?? 0) : null,
        ticketsResolved: tickets ? (t?.n ?? 0) : null,
        avgHours: t?.timed ? hours(t.ms! / t.timed) : null,
      };
    })
    .filter((r) => r.revenue !== 0 || r.orders || r.actions || r.leadsWorked || r.ticketsResolved)
    .sort((a, b) => b.revenue - a.revenue || b.actions - a.actions || a.name.localeCompare(b.name));

  const worked = leads?.reduce((s, r) => s + r.worked, 0) ?? 0;
  const converted = leads?.reduce((s, r) => s + r.converted, 0) ?? 0;
  const resolved = tickets?.reduce((s, r) => s + r.n, 0) ?? 0;
  const timed = tickets?.reduce((s, r) => s + r.timed, 0) ?? 0;
  return {
    rows,
    revenue: aed(revenue.reduce((s, r) => s + (r.id ? r.fils : 0), 0)),
    unassigned: aed(money_.get(null) ?? 0),
    leads: leads && { worked, converted, rate: pct(converted, worked) },
    tickets: tickets && { resolved, avgHours: timed ? hours(tickets.reduce((s, r) => s + (r.ms ?? 0), 0) / timed) : null },
  };
}

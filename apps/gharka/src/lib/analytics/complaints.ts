import { eachDate } from "@foundry/commons/util/dates";
import { sql, type SQL } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Permission } from "../auth/permissions";
import { categoryLabels, createTicketCategoryService } from "../tickets/categories";
import { STATUS_LABEL, STATUSES } from "../tickets/schemas";
import { dubaiDay } from "./money";
import type { Scope } from "./scope";
import { orderFilter, ticketOrderFilter } from "./scope";

/** Shown in the category breakdown, but not counted as a complaint unless picked in the filter. */
const NOT_A_COMPLAINT = "feedback";
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DONE = sql`('resolved', 'closed')`;

/** Tickets raised in the range, narrowed by the complaint filters. Plan, size and area apply through the ticket's order. */
function ticketRows(org: string, scope: Scope, complaintsOnly = true): SQL {
  const parts: SQL[] = [];
  if (scope.category) parts.push(sql` AND t.category = ${scope.category}`);
  else if (complaintsOnly) parts.push(sql` AND t.category != ${NOT_A_COMPLAINT}`);
  if (scope.subcategory) parts.push(sql` AND t.subcategory = ${scope.subcategory}`);
  if (scope.status) parts.push(sql` AND t.status = ${scope.status}`);
  if (scope.priority) parts.push(sql` AND t.priority = ${scope.priority}`);
  return sql`SELECT t.* FROM tickets t WHERE t.organization_id = ${org} AND t.created_at >= ${scope.fromMs} AND t.created_at <= ${scope.toMs}${ticketOrderFilter(scope, org, "t")}${sql.join(parts, sql``)}`;
}

// No staff reply yet: an internal note is not one.
const UNANSWERED = sql`r.status = 'open' AND NOT EXISTS (SELECT 1 FROM ticket_messages m
  WHERE m.ticket_id = r.id AND m.organization_id = r.organization_id AND m.author_type = 'staff' AND m.internal = 0)`;

export async function complaintsReport(db: CrmDb, org: string, scope: Scope, permissions: readonly Permission[], now: number) {
  const rows = ticketRows(org, scope);
  const customers = permissions.includes("customer:read");
  const orders = permissions.includes("order:read");
  const [[k], dayRows, categoryRows, subRows, statusRows, list, plans, areas, repeats, [delivered]] = await Promise.all([
    db.all<{ total: number; open: number; resolved: number; avgMs: number | null; urgent: number; overdue: number; unanswered: number; repeats: number }>(sql`
      SELECT count(*) AS total,
        count(CASE WHEN r.status NOT IN ${DONE} THEN 1 END) AS open,
        count(CASE WHEN r.status IN ${DONE} THEN 1 END) AS resolved,
        avg(r.closed_at - r.created_at) AS avgMs,
        count(CASE WHEN r.priority IN ('high', 'urgent') AND r.status NOT IN ${DONE} THEN 1 END) AS urgent,
        count(CASE WHEN r.status IN ('open', 'in_progress') AND r.last_message_at < ${now - DAY_MS} THEN 1 END) AS overdue,
        count(CASE WHEN ${UNANSWERED} THEN 1 END) AS unanswered,
        (SELECT count(*) FROM (SELECT 1 FROM (${rows}) GROUP BY customer_id HAVING count(*) > 1)) AS repeats
      FROM (${rows}) r`),
    db.all<{ day: string; n: number }>(sql`SELECT ${dubaiDay(sql`r.created_at`)} AS day, count(*) AS n FROM (${rows}) r GROUP BY day`),
    db.all<{ category: string; n: number }>(sql`SELECT category, count(*) AS n FROM (${ticketRows(org, scope, false)}) GROUP BY category`),
    db.all<{ category: string; subcategory: string | null; n: number }>(sql`SELECT category, subcategory, count(*) AS n FROM (${rows})
      GROUP BY category, subcategory ORDER BY n DESC, category, subcategory`),
    db.all<{ key: string; n: number }>(sql`SELECT CASE WHEN ${UNANSWERED} THEN 'new' ELSE r.status END AS key, count(*) AS n FROM (${rows}) r GROUP BY key`),
    createTicketCategoryService(db, org).list(),
    orders
      ? db.all<{ name: string | null; n: number }>(sql`SELECT coalesce(p.name, o.plan_key) AS name, count(*) AS n FROM (${rows}) r
          LEFT JOIN orders o ON o.id = r.order_id AND o.organization_id = r.organization_id
          LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
          GROUP BY 1 ORDER BY n DESC, name`)
      : Promise.resolve(null),
    customers
      ? db.all<{ name: string | null; n: number }>(sql`SELECT min(trim(a.area)) || ', ' || a.emirate AS name, count(*) AS n FROM (${rows}) r
          LEFT JOIN orders o ON o.id = r.order_id AND o.organization_id = r.organization_id
          LEFT JOIN customer_addresses a ON a.id = o.address_id AND a.organization_id = o.organization_id
          GROUP BY a.emirate, lower(trim(a.area)) ORDER BY n DESC, name`)
      : Promise.resolve(null),
    customers
      ? db.all<{ id: string; name: string; n: number; lastDay: string; topCategory: string }>(sql`WITH base AS (${rows})
          SELECT c.id, c.name, count(*) AS n, ${dubaiDay(sql`max(b.created_at)`)} AS lastDay,
            (SELECT x.category FROM base x WHERE x.customer_id = c.id GROUP BY x.category ORDER BY count(*) DESC, x.category LIMIT 1) AS topCategory
          FROM base b JOIN customers c ON c.id = b.customer_id AND c.organization_id = b.organization_id
          GROUP BY c.id HAVING count(*) > 1 ORDER BY n DESC, max(b.created_at) DESC LIMIT 10`)
      : Promise.resolve(null),
    // Delivery counts are order data.
    orders
      ? db.all<{ n: number }>(sql`SELECT count(*) AS n FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
          WHERE dl.organization_id = ${org} AND dl.status = 'scheduled'
          AND dl.date >= ${scope.from} AND dl.date <= ${scope.to < scope.today ? scope.to : scope.today}${orderFilter(scope)}`)
      : Promise.resolve([undefined]),
  ]);

  const label = (category: string) => categoryLabels(list, category, null).category;
  const days = new Map(dayRows.map((d) => [d.day, d.n]));
  const counts = new Map(categoryRows.map((c) => [c.category, c.n]));
  const statusCounts = new Map(statusRows.map((s) => [s.key, s.n]));
  const slices = (found: { name: string | null; n: number }[] | null, missing: string) =>
    found && found.map((r) => ({ label: r.name ?? missing, n: r.n, linked: r.name != null }));
  const deliveries = delivered?.n ?? null;
  return {
    total: k!.total,
    open: k!.open,
    resolved: k!.resolved,
    urgent: k!.urgent,
    resolutionRate: k!.total ? Math.round((k!.resolved / k!.total) * 1000) / 10 : null,
    avgHours: k!.avgMs == null ? null : Math.round((k!.avgMs / HOUR_MS) * 10) / 10,
    deliveries,
    perHundred: deliveries ? Math.round((k!.total / deliveries) * 10_000) / 100 : null,
    attention: { urgent: k!.urgent, overdue: k!.overdue, unanswered: k!.unanswered, repeatCustomers: k!.repeats },
    days: [...eachDate(scope.from, scope.to)].map((day) => ({ day, n: days.get(day) ?? 0 })),
    categories: [...new Set([...list.map((c) => c.key), ...counts.keys()])].map((key) => ({ key, label: label(key), n: counts.get(key) ?? 0, muted: key === NOT_A_COMPLAINT })),
    subcategories: subRows.map((r) => {
      const names = categoryLabels(list, r.category, r.subcategory);
      return { label: names.subcategory ? `${names.subcategory} · ${names.category}` : `${names.category} · no sub-category`, n: r.n, category: r.category };
    }),
    statuses: ["new", ...STATUSES].flatMap((key) => {
      const n = statusCounts.get(key);
      return n ? [{ key, label: key === "new" ? "New" : STATUS_LABEL[key as (typeof STATUSES)[number]], n }] : [];
    }),
    plans: slices(plans, "Not linked to an order"),
    areas: slices(areas, "Not linked to an address"),
    repeats: repeats && repeats.map((r) => ({ ...r, topCategory: label(r.topCategory) })),
  };
}

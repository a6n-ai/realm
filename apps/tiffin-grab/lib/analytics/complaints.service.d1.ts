import { zonedDateIso } from "@foundry/commons";
import { and, desc, eq, gte, inArray, isNull, lte, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { OPEN_TICKET_STATUSES } from "@/db/schema/enums";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { chunks } from "@/lib/menu/batch.d1";
import { ratePct } from "@/lib/money";
import {
  COMPLAINT_CATEGORIES,
  NOT_LINKED,
  scopeToComplaintFilters,
  type ComplaintFilters,
} from "@/lib/support/complaint-filters.pure";
import { STATUS_LABEL } from "@/lib/support/ticket-status";
import { categoryLabel, subcategoryLabel, TICKET_CATEGORIES } from "@/lib/support/ticket-taxonomy";
import { OVERDUE_MS } from "@/lib/support/tickets.service.d1";
import { orgScope } from "@/lib/tenant/org-scope.d1";
import { intCount, noOrgs } from "./metrics/scope.d1";

const inStrings = (col: AnyColumn, vals: readonly string[]): SQL =>
  vals.length === 0
    ? sql`1 = 0`
    : vals.length <= 90
      ? inArray(col, [...vals])
      : sql`${col} in (select value from json_each(${JSON.stringify(vals)}))`;

const NO_STAFF_REPLY = sql`not exists (
  select 1 from ticket_messages m
  where m.ticket_id = ${s.tickets.id} and m.author_type = 'staff'
)`;

const IS_NEW = and(eq(s.tickets.status, "open"), NO_STAFF_REPLY)!;

const ticketOrgWhere = (orgIds: AnalyticsScope["orgIds"]) => orgScope(s.orders.organizationId, orgIds);

function statusCondition(statuses: string[]): SQL | undefined {
  if (statuses.length === 0) return undefined;
  const stored = statuses.filter((st) => st !== "new");
  const parts: (SQL | undefined)[] = [];
  if (stored.length) parts.push(inStrings(s.tickets.status, stored));
  if (statuses.includes("new")) parts.push(IS_NEW);
  return parts.length === 1 ? parts[0] : or(...(parts as SQL[]));
}

function linkedCondition(values: string[], column: AnyColumn): SQL | undefined {
  if (values.length === 0) return undefined;
  const real = values.filter((v) => v !== NOT_LINKED);
  const parts: SQL[] = [];
  if (real.length) parts.push(inStrings(column, real));
  if (values.includes(NOT_LINKED)) parts.push(isNull(s.tickets.orderId));
  return parts.length === 1 ? parts[0] : or(...parts);
}

export function complaintWhere(f: ComplaintFilters, opts: { complaintsOnly?: boolean } = {}): SQL | undefined {
  const parts: (SQL | undefined)[] = [];
  if (f.from != null) parts.push(gte(s.tickets.createdAt, f.from));
  if (f.to != null) parts.push(lte(s.tickets.createdAt, f.to));
  if (f.categories.length) parts.push(inStrings(s.tickets.category, f.categories));
  else if (opts.complaintsOnly) parts.push(inStrings(s.tickets.category, COMPLAINT_CATEGORIES));
  if (f.subcategories.length) parts.push(inStrings(s.tickets.subcategory, f.subcategories));
  parts.push(statusCondition(f.statuses));
  if (f.priorities.length) parts.push(inStrings(s.tickets.priority, f.priorities));
  parts.push(linkedCondition(f.plans, s.plans.key));
  parts.push(linkedCondition(f.mealSizes, s.mealSizes.key));
  parts.push(linkedCondition(f.zones, s.deliveryZones.name));
  const defined = parts.filter((p): p is SQL => p != null);
  return defined.length ? and(...defined) : undefined;
}

function where(scope: AnalyticsScope, complaintsOnly = true) {
  return and(complaintWhere(scopeToComplaintFilters(scope), { complaintsOnly }), ticketOrgWhere(scope.orgIds));
}

const countWhere = (cond: SQL) =>
  sql<number>`cast(coalesce(sum(case when ${cond} then 1 else 0 end), 0) as integer)`;

export type ComplaintKpis = {
  total: number;
  open: number;
  resolved: number;
  resolutionRatePct: number | null;
  avgResolutionHours: number | null;
  perHundredTiffins: number | null;
  deliveredTiffins: number;
};

async function deliveredTiffins(db: Db, scope: AnalyticsScope): Promise<number> {
  if (noOrgs(scope)) return 0;
  const parts: (SQL | undefined)[] = [
    eq(s.deliveries.status, "scheduled"),
    eq(s.deliveries.optimoCompletionStatus, "success"),
    gte(s.deliveries.deliveryDate, zonedDateIso(scope.fromMs, scope.tz)),
    lte(s.deliveries.deliveryDate, zonedDateIso(scope.toMs, scope.tz)),
  ];
  if (scope.plans.length) parts.push(inStrings(s.plans.key, scope.plans));
  if (scope.mealSizes.length) parts.push(inStrings(s.mealSizes.key, scope.mealSizes));
  if (scope.zones.length) parts.push(inStrings(s.deliveryZones.name, scope.zones));
  const org = ticketOrgWhere(scope.orgIds);
  if (org) parts.push(org);

  const [row] = await db
    .select({ units: sql<number>`cast(coalesce(sum(${s.deliveries.tiffinUnits}), 0) as integer)` })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
    .where(and(...parts));
  return Number(row?.units ?? 0);
}

export async function getComplaintKpis(db: Db, scope: AnalyticsScope): Promise<ComplaintKpis> {
  if (noOrgs(scope)) {
    return {
      total: 0,
      open: 0,
      resolved: 0,
      resolutionRatePct: null,
      avgResolutionHours: null,
      perHundredTiffins: null,
      deliveredTiffins: 0,
    };
  }
  const cond = where(scope);
  const [[row], tiffins] = await Promise.all([
    db
      .select({
        total: intCount,
        open: countWhere(inArray(s.tickets.status, [...OPEN_TICKET_STATUSES])),
        resolved: countWhere(inArray(s.tickets.status, ["resolved", "closed"])),
        avgMs: sql<number | null>`avg(case when ${s.tickets.closedAt} is not null then ${s.tickets.closedAt} - ${s.tickets.createdAt} end)`,
      })
      .from(s.tickets)
      .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
      .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
      .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
      .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
      .where(cond),
    deliveredTiffins(db, scope),
  ]);

  const total = Number(row?.total ?? 0);
  const resolved = Number(row?.resolved ?? 0);
  const avgMs = row?.avgMs ?? null;
  return {
    total,
    open: Number(row?.open ?? 0),
    resolved,
    resolutionRatePct: total > 0 ? ratePct(resolved, total) : null,
    avgResolutionHours: avgMs != null ? Math.round((Number(avgMs) / 3_600_000) * 10) / 10 : null,
    perHundredTiffins: tiffins > 0 ? Math.round((total / tiffins) * 100 * 100) / 100 : null,
    deliveredTiffins: tiffins,
  };
}

/**
 * Per local day of last activity (what the tickets list prints), not `created_at`; tickets with no messages use when
 * opened.
 */
export async function getComplaintDaily(db: Db, scope: AnalyticsScope): Promise<{ iso: string; n: number }[]> {
  if (noOrgs(scope)) return [];
  const activityAt = sql<number>`coalesce((
    select max(${s.ticketMessages.createdAt}) from ${s.ticketMessages} where ${s.ticketMessages.ticketId} = ${s.tickets.id}
  ), ${s.tickets.createdAt})`;
  const rows = await db
    .select({ activityAt })
    .from(s.tickets)
    .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
    .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
    .where(where(scope));
  const counts = new Map<string, number>();
  for (const r of rows) {
    const iso = zonedDateIso(Number(r.activityAt), scope.tz);
    counts.set(iso, (counts.get(iso) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([iso, n]) => ({ iso, n }));
}

/**
 * complaintsOnly is false on purpose: Feedback & Suggestions is not a complaint metric but is still shown and
 * clickable.
 */
export async function getByCategory(db: Db, scope: AnalyticsScope) {
  const rows = noOrgs(scope)
    ? []
    : await db
        .select({ category: s.tickets.category, n: intCount })
        .from(s.tickets)
        .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
        .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
        .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
        .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
        .where(where(scope, false))
        .groupBy(s.tickets.category);

  const counts = new Map(rows.map((r) => [r.category as string, Number(r.n)]));
  return TICKET_CATEGORIES.map((c) => ({
    value: c as string,
    category: categoryLabel(c),
    n: counts.get(c) ?? 0,
    isComplaint: (COMPLAINT_CATEGORIES as string[]).includes(c),
  })).concat(
    rows
      .filter((r) => !(TICKET_CATEGORIES as readonly string[]).includes(r.category as string))
      .map((r) => ({ value: r.category as string, category: categoryLabel(r.category), n: Number(r.n), isComplaint: true })),
  );
}

export async function getStatusMix(db: Db, scope: AnalyticsScope) {
  const [row] = noOrgs(scope)
    ? [undefined]
    : await db
        .select({
          isNew: countWhere(IS_NEW),
          open: countWhere(eq(s.tickets.status, "open")),
          inProgress: countWhere(eq(s.tickets.status, "in_progress")),
          waiting: countWhere(eq(s.tickets.status, "waiting_on_customer")),
          resolved: countWhere(eq(s.tickets.status, "resolved")),
          closed: countWhere(eq(s.tickets.status, "closed")),
        })
        .from(s.tickets)
        .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
        .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
        .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
        .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
        .where(where(scope));

  const isNew = Number(row?.isNew ?? 0);
  return [
    { value: "new", status: "New", n: isNew },
    { value: "open", status: STATUS_LABEL.open, n: Math.max(0, Number(row?.open ?? 0) - isNew) },
    { value: "in_progress", status: STATUS_LABEL.in_progress, n: Number(row?.inProgress ?? 0) },
    { value: "waiting_on_customer", status: STATUS_LABEL.waiting_on_customer, n: Number(row?.waiting ?? 0) },
    { value: "resolved", status: STATUS_LABEL.resolved, n: Number(row?.resolved ?? 0) },
    { value: "closed", status: STATUS_LABEL.closed, n: Number(row?.closed ?? 0) },
  ];
}

export const PRIORITY_ORDER = ["urgent", "high", "normal", "low"] as const;

export async function getPriorityMix(db: Db, scope: AnalyticsScope) {
  const rows = noOrgs(scope)
    ? []
    : await db
        .select({ priority: s.tickets.priority, n: intCount })
        .from(s.tickets)
        .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
        .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
        .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
        .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
        .where(where(scope))
        .groupBy(s.tickets.priority);
  const counts = new Map(rows.map((r) => [r.priority as string, Number(r.n)]));
  return PRIORITY_ORDER.map((p) => ({ value: p, n: counts.get(p) ?? 0 }));
}

export async function getTopIssues(db: Db, scope: AnalyticsScope, limit = 8) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({ category: s.tickets.category, subcategory: s.tickets.subcategory, n: intCount })
    .from(s.tickets)
    .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
    .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
    .where(where(scope))
    .groupBy(s.tickets.category, s.tickets.subcategory)
    .orderBy(desc(intCount))
    .limit(limit);

  return rows.map((r) => ({
    category: r.category as string,
    subcategory: r.subcategory ?? "",
    label: subcategoryLabel(r.category, r.subcategory) ?? categoryLabel(r.category),
    categoryLabel: categoryLabel(r.category),
    n: Number(r.n),
  }));
}

export async function getRepeatCustomers(db: Db, scope: AnalyticsScope, limit = 8) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({
      publicId: s.users.id,
      name: s.users.name,
      email: s.users.email,
      n: intCount,
      lastAt: sql<number>`max(${s.tickets.createdAt})`,
      userId: s.users.id,
    })
    .from(s.tickets)
    .innerJoin(s.users, eq(s.tickets.raisedBy, s.users.id))
    .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
    .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
    .where(where(scope))
    .groupBy(s.users.id, s.users.name, s.users.email)
    .having(sql`count(*) > 1`)
    .orderBy(desc(intCount))
    .limit(limit);
  if (rows.length === 0) return [];

  const cond = where(scope);
  const cats: { userId: string; category: string; n: number }[] = [];
  for (const part of chunks(rows.map((r) => r.userId))) {
    cats.push(
      ...(await db
        .select({ userId: s.tickets.raisedBy, category: s.tickets.category, n: intCount })
        .from(s.tickets)
        .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
        .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
        .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
        .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
        .where(and(cond, inArray(s.tickets.raisedBy, part)))
        .groupBy(s.tickets.raisedBy, s.tickets.category)),
    );
  }
  const top = new Map<string, { category: string; n: number }>();
  for (const c of cats) {
    const n = Number(c.n);
    const cur = top.get(c.userId);
    if (!cur || n > cur.n || (n === cur.n && c.category < cur.category)) {
      top.set(c.userId, { category: c.category, n });
    }
  }
  return rows.map(({ userId, ...r }) => {
    const topCategory = top.get(userId)?.category ?? null;
    return {
      ...r,
      n: Number(r.n),
      lastAt: Number(r.lastAt),
      topCategory,
      topCategoryLabel: topCategory ? categoryLabel(topCategory) : null,
    };
  });
}

export async function getByPlan(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({ key: s.plans.key, name: s.plans.name, n: intCount })
    .from(s.tickets)
    .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
    .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
    .where(where(scope))
    .groupBy(s.plans.key, s.plans.name);
  return rows.map((r) => ({
    value: r.key ?? NOT_LINKED,
    label: r.name ?? "Not linked to an order",
    n: Number(r.n),
  }));
}

export async function getByZone(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({ name: s.deliveryZones.name, n: intCount })
    .from(s.tickets)
    .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
    .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
    .where(where(scope))
    .groupBy(s.deliveryZones.name);
  return rows.map((r) => ({ value: r.name ?? NOT_LINKED, label: r.name ?? "Not linked to an order", n: Number(r.n) }));
}

export type NeedsAttention = {
  urgent: number;
  overdue: number;
  unanswered: number;
  repeatCustomers: number;
};

export async function getNeedsAttention(db: Db, scope: AnalyticsScope, now = Date.now()): Promise<NeedsAttention> {
  if (noOrgs(scope)) return { urgent: 0, overdue: 0, unanswered: 0, repeatCustomers: 0 };
  const cond = where(scope);
  const lastMessage = sql`(
    select max(m.created_at) from ticket_messages m where m.ticket_id = ${s.tickets.id}
  )`;

  const [[row], repeats] = await Promise.all([
    db
      .select({
        urgent: countWhere(and(inArray(s.tickets.priority, ["high", "urgent"]), inArray(s.tickets.status, [...OPEN_TICKET_STATUSES]))!),
        overdue: countWhere(and(inArray(s.tickets.status, ["open", "in_progress"]), sql`${lastMessage} < ${now - OVERDUE_MS}`)!),
        unanswered: countWhere(IS_NEW),
      })
      .from(s.tickets)
      .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
      .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
      .leftJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
      .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id))
      .where(cond),
    getRepeatCustomers(db, scope, 100),
  ]);

  return {
    urgent: Number(row?.urgent ?? 0),
    overdue: Number(row?.overdue ?? 0),
    unanswered: Number(row?.unanswered ?? 0),
    repeatCustomers: repeats.length,
  };
}

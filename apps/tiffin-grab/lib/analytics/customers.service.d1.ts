import { zonedDateIso } from "@foundry/commons";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { and, eq, isNotNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { bucketCounts } from "@/lib/analytics/buckets";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { lastTiffinSql, ordersListWhere } from "@/lib/orders/queries.d1";
import { countCustomers, countOrders, scopeToOrdersCondition } from "./metrics/orders.d1";
import { dateWhere, intCount, noOrgs, ordersScope } from "./metrics/scope.d1";

const distinctUsers = sql<number>`cast(count(distinct ${s.orders.userId}) as integer)`;

export type CustomerStats = {
  /** Distinct customers with an order created in range (equals the Orders listing's customers). */
  customers: number;
  /** Distinct customers with an active order created in range or still running in range. */
  activeCustomers: number;
  /** Distinct customers whose active order has a paused delivery today. Not range-dependent. */
  pausedToday: number;
  /** Cancelled orders created in range (countOrders, equals the Orders listing). */
  cancelledOrders: number;
};

const listingWhere = (db: Db, scope: AnalyticsScope) => ordersListWhere(db, scopeToOrdersCondition(scope), scope.orgIds);

export async function getCustomerStats(db: Db, scope: AnalyticsScope, now = Date.now()): Promise<CustomerStats> {
  if (noOrgs(scope)) return { customers: 0, activeCustomers: 0, pausedToday: 0, cancelledOrders: 0 };
  const from = isoDateInZone(scope.fromMs, scope.tz);
  const to = isoDateInZone(scope.toMs, scope.tz);
  const today = isoDateInZone(now, scope.tz);

  const [[activeRow], [pausedRow], customers, cancelledOrders] = await Promise.all([
    db
      .select({ n: distinctUsers })
      .from(s.orders)
      .where(
        and(
          ordersScope(scope),
          eq(s.orders.status, "active"),
          or(
            dateWhere(s.orders.createdAt, { fromMs: scope.fromMs, toMs: scope.toMs }),
            and(lte(s.orders.startDate, to), sql`${lastTiffinSql} >= ${from}`),
          ),
        ),
      ),
    db
      .select({ n: distinctUsers })
      .from(s.orders)
      .where(
        and(
          ordersScope(scope),
          eq(s.orders.status, "active"),
          sql`exists (select 1 from ${s.deliveries} d where d.order_id = orders.id and d.status = 'paused' and d.delivery_date = ${today})`,
        ),
      ),
    countCustomers(db, scope),
    countOrders(db, scope, { status: ["cancelled"] }),
  ]);
  return {
    customers,
    activeCustomers: Number(activeRow?.n ?? 0),
    pausedToday: Number(pausedRow?.n ?? 0),
    cancelledOrders,
  };
}

/** Accounts created per local day (sparse). With client or facet filters, only accounts holding an order in scope. */
export async function getSignupDaily(db: Db, scope: AnalyticsScope): Promise<{ iso: string; n: number }[]> {
  if (noOrgs(scope)) return [];
  const scoped = ordersScope(scope);
  const rows = await db
    .select({ createdAt: s.users.createdAt })
    .from(s.users)
    .where(
      and(
        eq(s.users.role, "user"),
        dateWhere(s.users.createdAt, { fromMs: scope.fromMs, toMs: scope.toMs }),
        scoped ? sql`exists (select 1 from ${s.orders} where ${s.orders.userId} = users.id and ${scoped})` : undefined,
      ),
    );
  const counts = new Map<string, number>();
  for (const r of rows) {
    const iso = zonedDateIso(Number(r.createdAt), scope.tz);
    counts.set(iso, (counts.get(iso) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([iso, n]) => ({ iso, n }));
}

export async function getSignupTrend(db: Db, scope: AnalyticsScope, now = Date.now()) {
  return bucketCounts(
    await getSignupDaily(db, scope),
    ["n"],
    isoDateInZone(scope.fromMs, scope.tz),
    isoDateInZone(scope.toMs, scope.tz),
    isoDateInZone(now, scope.tz),
  );
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  active: "Active",
  waitlisted: "Waitlisted",
  cancelled: "Cancelled",
  paused: "Paused",
  completed: "Over",
};

/** Orders created in range by status; the same rows the Orders listing shows for the scope. */
export async function getSubscriptionMix(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({ status: s.orders.status, n: intCount })
    .from(s.orders)
    .where(listingWhere(db, scope))
    .groupBy(s.orders.status);
  return rows.map((r) => ({ status: ORDER_STATUS_LABELS[r.status] ?? r.status, key: r.status, n: Number(r.n) }));
}

export async function getTopCities(db: Db, limit = 8, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({ city: s.users.city, n: distinctUsers })
    .from(s.orders)
    .innerJoin(s.users, eq(s.orders.userId, s.users.id))
    .where(and(isNotNull(s.users.city), listingWhere(db, scope)))
    .groupBy(s.users.city)
    .orderBy(sql`count(distinct ${s.orders.userId}) desc`)
    .limit(limit);
  return rows.map((r) => ({ city: r.city ?? "Unknown", n: Number(r.n) }));
}

import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { ratePct } from "@/lib/money";
import { dateWhereCalendar, intCount, noOrgs, ordersScope } from "./metrics/scope.d1";

export type OperationsStats = {
  totalDeliveries: number;
  skipped: number;
  cancelled: number;
  skipRatePct: number;
};

/** Deliveries by delivery date, for orders in the client / facet scope (the order's own organization_id). */
export function deliveryWhere(scope: AnalyticsScope) {
  const orderScope = ordersScope(scope);
  return and(
    dateWhereCalendar(s.deliveries.deliveryDate, { fromMs: scope.fromMs, toMs: scope.toMs, tz: scope.tz }),
    orderScope ? sql`${s.deliveries.orderId} in (select ${s.orders.id} from ${s.orders} where ${orderScope})` : undefined,
  );
}

export async function getOperationsStats(db: Db, scope: AnalyticsScope): Promise<OperationsStats> {
  if (noOrgs(scope)) return { totalDeliveries: 0, skipped: 0, cancelled: 0, skipRatePct: 0 };
  const where = deliveryWhere(scope);
  const [[totalRow], [skippedRow], [cancelledRow]] = await Promise.all([
    db.select({ n: intCount }).from(s.deliveries).where(where),
    db.select({ n: intCount }).from(s.deliveries).where(and(eq(s.deliveries.status, "skipped"), where)),
    db.select({ n: intCount }).from(s.deliveries).where(and(eq(s.deliveries.status, "cancelled"), where)),
  ]);
  const totalDeliveries = Number(totalRow?.n ?? 0);
  const skipped = Number(skippedRow?.n ?? 0);
  const cancelled = Number(cancelledRow?.n ?? 0);
  return {
    totalDeliveries,
    skipped,
    cancelled,
    skipRatePct: totalDeliveries > 0 ? ratePct(skipped, totalDeliveries) : 0,
  };
}

const STATUS_LABELS: Record<string, string> = {
  scheduled: "Scheduled",
  paused: "Paused",
  skipped: "Skipped",
  cancelled: "Cancelled",
};

export async function getDeliveryStatusMix(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const where = deliveryWhere(scope);
  const rows = await db
    .select({ status: s.deliveries.status, n: intCount })
    .from(s.deliveries)
    .where(where)
    .groupBy(s.deliveries.status);
  return rows.map((r) => ({ status: STATUS_LABELS[r.status] ?? r.status, key: r.status, n: Number(r.n) }));
}

export async function getRouteLoadByDriver(db: Db, limit = 10, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const where = deliveryWhere(scope);
  const rows = await db
    .select({ driver: s.deliveries.routeDriverName, n: intCount })
    .from(s.deliveries)
    .where(and(isNotNull(s.deliveries.routeDriverName), where))
    .groupBy(s.deliveries.routeDriverName)
    .orderBy(sql`count(*) desc`)
    .limit(limit);
  return rows.map((r) => ({ driver: r.driver ?? "Unassigned", n: Number(r.n) }));
}

type DeliveryDayStatus = "scheduled" | "paused" | "skipped" | "cancelled";

/** Per-day rows split by status, sparse (days with no deliveries are absent); same where-clause as the status counts. */
export async function getDeliveriesDaily(db: Db, scope: AnalyticsScope) {
  const rows = noOrgs(scope)
    ? []
    : await db
        .select({ iso: s.deliveries.deliveryDate, status: s.deliveries.status, n: intCount })
        .from(s.deliveries)
        .where(deliveryWhere(scope))
        .groupBy(s.deliveries.deliveryDate, s.deliveries.status);
  const byDay = new Map<string, Record<DeliveryDayStatus, number>>();
  for (const r of rows) {
    const d = byDay.get(r.iso) ?? { scheduled: 0, paused: 0, skipped: 0, cancelled: 0 };
    if (r.status in d) d[r.status as keyof typeof d] += Number(r.n);
    byDay.set(r.iso, d);
  }
  return [...byDay].map(([iso, d]) => ({ iso, ...d }));
}

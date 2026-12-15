import { zonedDateIso } from "@foundry/commons";
import { eachDate, isoDateInZone } from "@foundry/commons/util/dates";
import { and, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { clampToToday } from "@/lib/analytics/clamp";
import { ordersDrillHref } from "@/lib/analytics/drill";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import {
  earliestRelevantEnd,
  summarizeTrialConversion,
  TRIAL_CONVERT_WINDOW_DAYS,
  type TrialConversionStats,
} from "@/lib/analytics/trial-conversion";
import { zonedRangeMs } from "@/lib/dates/epoch-window";
import { lastTiffinSql, laterPaidOrderBookedAtSql, ordersListWhere } from "@/lib/orders/queries.d1";
import { getComplaintDaily } from "./complaints.service.d1";
import { getSignupDaily } from "./customers.service.d1";
import { revenueBy } from "./metrics/money.d1";
import { scopeToOrdersCondition } from "./metrics/orders.d1";
import { getDeliveriesDaily } from "./operations.service.d1";
import { getProfitabilityReport, type ProfitabilityReport } from "./profitability.service.d1";
import { noOrgs, ordersScope, ranOrders } from "./metrics/scope.d1";

export type { TrialConversionStats };
export { TRIAL_CONVERT_WINDOW_DAYS };

/**
 * A cancelled trial nobody paid for never ran. "Converted" is the Renewals desk rule (`laterPaidOrderSql`: any later
 * non-trial, non-cancelled plan, unpaid included), dated by booking.
 */
export async function getTrialToPlanConversion(
  db: Db,
  scope: AnalyticsScope,
  now = Date.now(),
): Promise<TrialConversionStats> {
  const from = isoDateInZone(scope.fromMs, scope.tz);
  const to = isoDateInZone(scope.toMs, scope.tz);
  const todayIso = isoDateInZone(now, scope.tz);
  if (noOrgs(scope)) {
    return summarizeTrialConversion({ fromIso: from, toIso: to, todayIso, trials: [] });
  }
  const bookedWindow = zonedRangeMs(from, to, scope.tz);
  const rows = await db
    .select({
      orderId: s.orders.id,
      endDate: sql<string | null>`${lastTiffinSql}`,
      bookedAt: sql<number | null>`${laterPaidOrderBookedAtSql}`,
    })
    .from(s.orders)
    .where(
      and(
        ordersScope(scope),
        isNotNull(s.orders.trialLength),
        isNotNull(s.orders.userId),
        ranOrders,
        sql`(${lastTiffinSql} between ${earliestRelevantEnd(from)} and ${to} or ${laterPaidOrderBookedAtSql} between ${bookedWindow.from} and ${bookedWindow.to})`,
      ),
    );
  return summarizeTrialConversion({
    fromIso: from,
    toIso: to,
    todayIso,
    trials: rows.map((r) => ({
      orderId: String(r.orderId),
      endDate: r.endDate ? String(r.endDate).slice(0, 10) : "",
      convertedOn: r.bookedAt != null ? zonedDateIso(Number(r.bookedAt), scope.tz) : null,
    })),
  });
}

export type ScorecardRow = {
  date: string;
  revenue: number;
  orders: number;
  deliveries: number;
  skipped: number;
  signups: number;
  complaints: number;
  /** Profitability's profit for the day (WP-migrated tiffins excluded). */
  profit: number | null;
  href: string;
};

/** Longer ranges would be hundreds of rows; the card asks for a shorter range instead. */
export const SCORECARD_MAX_DAYS = 92;

async function getOrdersDaily(db: Db, scope: AnalyticsScope): Promise<{ iso: string; n: number }[]> {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({ createdAt: s.orders.createdAt })
    .from(s.orders)
    .where(ordersListWhere(db, scopeToOrdersCondition(scope), scope.orgIds));
  const counts = new Map<string, number>();
  for (const r of rows) {
    const iso = zonedDateIso(Number(r.createdAt), scope.tz);
    counts.set(iso, (counts.get(iso) ?? 0) + 1);
  }
  return [...counts].map(([iso, n]) => ({ iso, n }));
}

/**
 * Each column reuses its tab's per-day query, so totals match that tab's card. Except complaints: the card counts
 * tickets opened in range, the column files them on the last-activity day.
 */
export async function getDailyScorecard(
  db: Db,
  scope: AnalyticsScope,
  { now = Date.now(), profit }: { now?: number; profit?: ProfitabilityReport } = {},
): Promise<ScorecardRow[] | null> {
  const from = isoDateInZone(scope.fromMs, scope.tz);
  const to = isoDateInZone(scope.toMs, scope.tz);
  if (eachDate(from, to).length > SCORECARD_MAX_DAYS) return null;
  const [revenue, orderDays, deliveryDays, signups, complaints, profitReport] = await Promise.all([
    revenueBy(db, scope, "day"),
    getOrdersDaily(db, scope),
    getDeliveriesDaily(db, scope),
    getSignupDaily(db, scope),
    getComplaintDaily(db, scope),
    profit ?? getProfitabilityReport(db, { month: from.slice(0, 7), grain: "daily", scope, now }),
  ]);
  const noAccess = noOrgs(scope);
  const profitBy = new Map(profitReport.rows.map((r) => [r.date, r.profit]));
  const revenueByDay = new Map(revenue.map((r) => [r.key, r.net]));
  const ordersBy = new Map(orderDays.map((r) => [r.iso, r.n]));
  const deliveriesBy = new Map(deliveryDays.map((r) => [r.iso, r]));
  const signupsBy = new Map(signups.map((r) => [r.iso, r.n]));
  const complaintsBy = new Map(complaints.map((r) => [r.iso, r.n]));
  const shown = clampToToday({ from, to }, scope.tz, now);
  return (shown ? eachDate(shown.from, shown.to) : [])
    .reverse()
    .map((date) => {
      const d = deliveriesBy.get(date);
      const day = zonedRangeMs(date, date, scope.tz);
      return {
        date,
        revenue: revenueByDay.get(date) ?? 0,
        orders: ordersBy.get(date) ?? 0,
        deliveries: d ? d.scheduled + d.paused + d.skipped + d.cancelled : 0,
        skipped: d?.skipped ?? 0,
        signups: signupsBy.get(date) ?? 0,
        complaints: complaintsBy.get(date) ?? 0,
        profit: noAccess ? null : (profitBy.get(date) ?? 0),
        href: ordersDrillHref({ ...scope, fromMs: day.from, toMs: day.to }),
      };
    });
}

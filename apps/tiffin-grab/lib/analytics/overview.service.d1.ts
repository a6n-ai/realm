import { zonedDateIso } from "@foundry/commons";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { and, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import {
  earliestRelevantEnd,
  summarizeTrialConversion,
  TRIAL_CONVERT_WINDOW_DAYS,
  type TrialConversionStats,
} from "@/lib/analytics/trial-conversion";
import { zonedRangeMs } from "@/lib/dates/epoch-window";
import { lastTiffinSql, laterPaidOrderBookedAtSql } from "@/lib/orders/queries.d1";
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

export async function getDailyScorecard(
  _db: Db,
  _scope: AnalyticsScope,
  _opts: { now?: number; profit?: unknown } = {},
): Promise<ScorecardRow[] | null> {
  throw new Error("not ported: complaints.service, profitability.service");
}

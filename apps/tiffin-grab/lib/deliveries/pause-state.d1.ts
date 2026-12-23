import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { MOVED_AWAY } from "@/lib/deliveries/row-state.d1";
import { chunks } from "@/lib/menu/batch.d1";
import { HOLIDAY_DISMISSED_NOTE, isCustomerPaused } from "./pause-state.pure";

export { HOLIDAY_DISMISSED_NOTE, isCustomerPaused, isLapsedPause } from "./pause-state.pure";
export { pauseRows } from "./calendar/holiday-apply";
export { releasePausedRows } from "./calendar/pause";

export type Reader = Pick<Db, "select">;

// `deliveries.id` avoids Drizzle stripping table prefixes inside single-table queries, and `substr` avoids LIKE wildcard matching.
export const HOLIDAY_DISMISSED = sql`exists (select 1 from order_activities da where da.delivery_id = deliveries.id and da.type = 'note' and substr(da.note, 1, ${HOLIDAY_DISMISSED_NOTE.length}) = ${HOLIDAY_DISMISSED_NOTE})`;

export const CUSTOMER_PAUSED = sql`(${s.deliveries.status} = 'paused' and ${s.deliveries.holidayId} is null)`;

/**
 * Per order: dates that were paused through the day-set pause and never put back. A held row on
 * one of these dates is a lapsed pause (it has no route stop), which Move may release at once.
 * Old range pauses (null delivery_dates) are not day-set pauses and are ignored.
 */
export async function lapsedPauseDates(db: Db, orderIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (orderIds.length === 0) return out;
  for (const slice of chunks(orderIds)) {
    const logs = await db.select({
      orderId: s.subscriptionPauses.orderId,
      deliveryDates: s.subscriptionPauses.deliveryDates,
      releasedDates: s.subscriptionPauses.releasedDates,
    }).from(s.subscriptionPauses).where(and(inArray(s.subscriptionPauses.orderId, slice), isNotNull(s.subscriptionPauses.deliveryDates)));
    for (const log of logs) {
      const released = new Set(log.releasedDates ?? []);
      const set = out.get(log.orderId) ?? new Set<string>();
      for (const d of log.deliveryDates ?? []) if (!released.has(d)) set.add(d);
      out.set(log.orderId, set);
    }
  }
  return out;
}

/**
 * Computed on read, never stored: the plan has paused days still ahead and nothing left that is
 * going out (no scheduled row dated today or later, make-ups included). orders.status stays active.
 */
export async function isOrderFullyPaused(db: Db, orderId: string, today: string, now = Date.now()): Promise<boolean> {
  const rows = await db.select({
    status: s.deliveries.status,
    holidayId: s.deliveries.holidayId,
    deliveryDate: s.deliveries.deliveryDate,
    cutoffAt: s.deliveries.cutoffAt,
    movedAway: sql<number>`${MOVED_AWAY}`,
  }).from(s.deliveries).where(and(eq(s.deliveries.orderId, orderId), inArray(s.deliveries.status, ["scheduled", "paused"])));
  const goingOut = rows.some((r) => r.status === "scheduled" && !r.movedAway && r.deliveryDate >= today);
  const stillPaused = rows.some((r) => isCustomerPaused(r) && !isCutoffPassed(r.cutoffAt, now) && !r.movedAway);
  return stillPaused && !goingOut;
}

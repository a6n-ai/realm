import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { spanDays } from "./pause-charge";
import { combineLimits, summarizePauseUsage } from "./pause-limits.pure";

export { spanDays };
export { assertDaysPauseAllowed } from "./calendar/pause";

async function orderWeeks(db: Db, orderId: string): Promise<number> {
  const [order] = await db.select({ weeks: s.orders.durationWeeks }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  if (!order) throw new ValidationError("Order not found");
  return order.weeks;
}

export async function getPauseLimits(db: Db, orderId: string, weeks?: number | null) {
  const durationWeeks = weeks ?? (await orderWeeks(db, orderId));
  const [[pkg], [defs]] = await Promise.all([
    db.select({
      maxPauses: s.durationPackages.maxPauses,
      maxPauseDaysTotal: s.durationPackages.maxPauseDaysTotal,
      maxPauseStretchDays: s.durationPackages.maxPauseStretchDays,
    }).from(s.durationPackages).where(eq(s.durationPackages.weeks, durationWeeks)).limit(1),
    db.select({
      defaultMaxPauses: s.app.defaultMaxPauses,
      defaultMaxPauseDaysTotal: s.app.defaultMaxPauseDaysTotal,
      defaultMaxPauseStretchDays: s.app.defaultMaxPauseStretchDays,
    }).from(s.app).limit(1),
  ]);
  return combineLimits(pkg, defs);
}

/** D1 reads fresh without a process cache. */
export const getPauseLimitsForDisplay = (db: Db, orderId: string, weeks?: number | null) => getPauseLimits(db, orderId, weeks);

export async function getPauseUsage(db: Db, orderId: string) {
  const rows = await db.select({
    fromDate: s.subscriptionPauses.fromDate,
    untilDate: s.subscriptionPauses.untilDate,
    resumedAt: s.subscriptionPauses.resumedAt,
    deliveryDates: s.subscriptionPauses.deliveryDates,
    releasedDates: s.subscriptionPauses.releasedDates,
  }).from(s.subscriptionPauses).where(eq(s.subscriptionPauses.orderId, orderId));
  return summarizePauseUsage(rows);
}

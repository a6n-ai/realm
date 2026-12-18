import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { notificationOutbox } from "@/db/d1/schema";
import { notificationOutcomeWhere } from "@/lib/notifications/outcome.d1";
import { intCount } from "./metrics/scope.d1";

export type NotificationBuckets = { total: number; sent: number; skipped: number; failed: number; inFlight: number };

/**
 * Every outbox row falls in exactly one bucket, so sent + skipped + failed + inFlight = total.
 * A row sent with a non-"skipped" last_error (a retried send) is still Delivered.
 */
export async function getNotificationBuckets(created?: SQL): Promise<NotificationBuckets> {
  const [row] = await db
    .select({
      total: sql<number>`cast(count(*) as integer)`,
      sent: sql<number>`cast(count(*) filter (where ${notificationOutcomeWhere("delivered")}) as integer)`,
      skipped: sql<number>`cast(count(*) filter (where ${notificationOutcomeWhere("skipped")}) as integer)`,
      failed: sql<number>`cast(count(*) filter (where ${notificationOutcomeWhere("failed")}) as integer)`,
      inFlight: sql<number>`cast(count(*) filter (where ${notificationOutcomeWhere("inflight")}) as integer)`,
    })
    .from(notificationOutbox)
    .where(created);
  return row;
}

export async function getChannelCounts(created?: SQL): Promise<{ channel: string; n: number }[]> {
  return db.select({ channel: notificationOutbox.channel, n: intCount }).from(notificationOutbox).where(created).groupBy(notificationOutbox.channel);
}

export async function getStatusCounts(created?: SQL): Promise<{ status: string; n: number }[]> {
  return db.select({ status: notificationOutbox.status, n: intCount }).from(notificationOutbox).where(created).groupBy(notificationOutbox.status);
}

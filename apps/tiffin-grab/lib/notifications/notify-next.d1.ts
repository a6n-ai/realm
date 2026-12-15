import { eq, min } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

/** Earliest scheduled campaign send time: the only work the cron tick owns. null = none scheduled. */
export async function computeNotifyNextAt(db: Db): Promise<number | null> {
  const [row] = await db.select({ at: min(s.campaign.scheduledAt) }).from(s.campaign).where(eq(s.campaign.status, "scheduled"));
  return row?.at == null ? null : Number(row.at);
}

/** Earliest next_attempt_at among outbox rows still pending: what a Queue retry waits for. null = none. */
export async function earliestPendingAt(db: Db): Promise<number | null> {
  const [row] = await db.select({ at: min(s.notificationOutbox.nextAttemptAt) }).from(s.notificationOutbox).where(eq(s.notificationOutbox.status, "pending"));
  return row?.at == null ? null : Number(row.at);
}

import { normalizeEmail } from "@foundry/commons/util/email";
import type { ReviewNudgeStore, ReviewNudgeState } from "@foundry/google-reviews";
import { and, eq, lt, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appTodayIso } from "@/lib/dates/today";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

/** The D1 twin of drizzleReviewNudgeStore: two upserts, so a double trigger can never send twice (the email is unique). */
export function reviewNudgeStoreD1(db: Db): ReviewNudgeStore {
  const t = s.reviewNudges;
  return {
    async get(email: string): Promise<ReviewNudgeState | undefined> {
      const [row] = await db.select({ sentAt: t.sentAt, doneAt: t.doneAt }).from(t).where(eq(t.email, normalizeEmail(email))).limit(1);
      return row ?? undefined;
    },
    async markSent(email: string): Promise<void> {
      await db
        .insert(t)
        .values({ email: normalizeEmail(email), sentAt: new Date() } as never)
        .onConflictDoUpdate({ target: t.email, set: { sentAt: sql`coalesce(${t.sentAt}, excluded.sent_at)` } as never });
    },
    async markDone(email: string): Promise<void> {
      await db
        .insert(t)
        .values({ email: normalizeEmail(email), doneAt: new Date() } as never)
        .onConflictDoUpdate({ target: t.email, set: { doneAt: sql`coalesce(${t.doneAt}, excluded.done_at)` } as never });
    },
  };
}

/** Only customers who have actually eaten with us get asked: one past, still-scheduled delivery. */
export async function hasHadATiffin(db: Db, userId: string, now = Date.now()): Promise<boolean> {
  const today = appTodayIso((await getAppSettingsD1(db, now)).timezone, now);
  const [row] = await db
    .select({ id: s.deliveries.id })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .where(and(eq(s.orders.userId, userId), eq(s.deliveries.status, "scheduled"), lt(s.deliveries.deliveryDate, today)))
    .limit(1);
  return Boolean(row);
}

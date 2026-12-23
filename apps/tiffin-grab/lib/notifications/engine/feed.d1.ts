import type { FeedItem } from "@relay/engine";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export type { FeedItem };

const FEED_LIMIT = 30;

export async function getFeed(
  db: Db,
  userId: string,
): Promise<{ items: FeedItem[]; unread: number }> {
  const n = s.notifications;
  const [items, [unreadRow]] = await Promise.all([
    db
      .select({
        publicId: n.id,
        event: n.event,
        title: n.title,
        body: n.body,
        href: n.href,
        readAt: n.readAt,
        createdAt: n.createdAt,
      })
      .from(n)
      .where(eq(n.userId, userId))
      .orderBy(desc(n.createdAt), sql`${n}.rowid desc`)
      .limit(FEED_LIMIT),
    db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(n)
      .where(and(eq(n.userId, userId), isNull(n.readAt))),
  ]);

  return { items: items as FeedItem[], unread: Number(unreadRow?.count ?? 0) };
}

/** Mark the given notifications read (or all unread when no ids). Returns count. */
export async function markRead(
  db: Db,
  userId: string,
  publicIds?: string[],
): Promise<number> {
  const n = s.notifications;
  const onlyUnread = and(eq(n.userId, userId), isNull(n.readAt));
  const where =
    publicIds && publicIds.length > 0
      ? and(onlyUnread, sql`${n.id} in (select value from json_each(${JSON.stringify(publicIds)}))`)
      : onlyUnread;
  const rows = await db.update(n).set({ readAt: Date.now() }).where(where).returning({ id: n.id });
  return rows.length;
}

/**
 * Remove the given notifications from the user's feed (or the whole feed when no ids). Returns count.
 * A hard delete: only the feed reads these rows; delivery history lives in the outbox.
 */
export async function clearFeed(
  db: Db,
  userId: string,
  publicIds?: string[],
): Promise<number> {
  const n = s.notifications;
  const own = eq(n.userId, userId);
  const where =
    publicIds && publicIds.length > 0
      ? and(own, sql`${n.id} in (select value from json_each(${JSON.stringify(publicIds)}))`)
      : own;
  const rows = await db.delete(n).where(where).returning({ id: n.id });
  return rows.length;
}

import { eq } from "drizzle-orm";
import { getFeed as pkgGetFeed, markRead as pkgMarkRead, type FeedItem } from "@relay/engine";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db/d1/client";
import { users } from "@/db/d1/schema";
import { notifications } from "@/db/d1/schema";

export type { FeedItem };

/** Resolve the logged-in user's internal id, or null when no session. */
export async function currentUserId(): Promise<string | null> {
  const publicId = (await getSession())?.user?.id;
  if (!publicId) return null;
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, publicId));
  return row?.id ?? null;
}

// The package types its db as Postgres; these queries are plain select/update/delete and run on D1 as they are.
type FeedArgs = Parameters<typeof pkgGetFeed>;
const feedDb = db as unknown as FeedArgs[0];
const tables = { notifications } as unknown as FeedArgs[1];
const feedUser = (userId: string) => userId as unknown as FeedArgs[2];

export const getFeed = (userId: string) => pkgGetFeed(feedDb, tables, feedUser(userId));
export const markRead = (userId: string, publicIds?: string[]) => pkgMarkRead(feedDb, tables, feedUser(userId), publicIds);

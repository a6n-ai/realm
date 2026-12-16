// The in-app notification feed (the bell) as the app calls it: PG names and argument order, db bound here. A feed is personal: each call
// names a user, and only the signed-in user's own feed is served, so a caller that passes the wrong id still cannot read or clear another's.
import { AuthError, NotFoundError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import * as feed from "@/lib/notifications/feed.d1";

export type { FeedItem } from "@/lib/notifications/feed.d1";

async function own(userId: string): Promise<string> {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  if (session.user.id !== userId) throw new NotFoundError("Notifications not found");
  return userId;
}

export const getFeed = async (userId: string) => feed.getFeed(db, await own(userId));
export const markRead = async (userId: string, publicIds?: string[]) => feed.markRead(db, await own(userId), publicIds);
export const clearFeed = async (userId: string, publicIds?: string[]) => feed.clearFeed(db, await own(userId), publicIds);

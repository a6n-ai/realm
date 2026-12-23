import type { Db } from "@/db/d1/client";
import { clearFeed as engineClearFeed, getFeed as engineGetFeed, markRead as engineMarkRead, type FeedItem } from "./engine/feed.d1";

export type { FeedItem };

export const getFeed = (db: Db, userId: string) => engineGetFeed(db, userId);
export const markRead = (db: Db, userId: string, publicIds?: string[]) => engineMarkRead(db, userId, publicIds);
export const clearFeed = (db: Db, userId: string, publicIds?: string[]) => engineClearFeed(db, userId, publicIds);

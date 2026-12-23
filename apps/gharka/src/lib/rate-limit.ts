import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../db/client";
import { rateLimits } from "../db/schema";

const HOUR = 3_600_000;

// One atomic upsert, so concurrent requests cannot both take the last slot. last_request holds the window's END:
// Better Auth shares this table and deletes rows older than its own longest window (10 minutes).
export async function withinLimit(db: CrmDb, key: string, max: number, windowMs = HOUR): Promise<boolean> {
  const now = Date.now();
  const expired = sql`${rateLimits.lastRequest} <= ${now}`;
  const [row] = await db
    .insert(rateLimits)
    .values({ id: newId("rlm"), key, count: 1, lastRequest: now + windowMs })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        lastRequest: sql`case when ${expired} then ${now + windowMs} else ${rateLimits.lastRequest} end`,
      },
    })
    .returning({ count: rateLimits.count });
  return row!.count <= max;
}

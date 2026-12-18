import type { CrmDb } from "../../db/client";
import { withinLimit } from "../rate-limit";

const MINUTE = 60_000;
export const REALTIME_LIMITS = { typing: 120, token: 60 } as const;

/** Per signed-in user and per minute. A broken limiter lets the request through: chat must not go down with it. */
export async function realtimeAllowed(db: CrmDb, kind: keyof typeof REALTIME_LIMITS, userId: string): Promise<boolean> {
  try {
    return await withinLimit(db, `rt:${kind}:${userId}`, REALTIME_LIMITS[kind], MINUTE);
  } catch (err) {
    console.error("realtime rate limit", err);
    return true;
  }
}

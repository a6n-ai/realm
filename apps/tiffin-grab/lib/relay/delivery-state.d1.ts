import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { engineStatus, likePrefix, relaySendState, type DeliveryState } from "./delivery-state.pure";

export { engineStatus, relaySendState, type DeliveryState };

// Outbound only: reads local `relay_outbox` state and never calls Relay RPC.
// Skipped PG exports:
// - `relayAllStreamReason`, `suppressedEmails` (D1 has no `message_suppression` table and never calls Relay RPC here).

/** Dedupe keys starting with `prefix`, from `relay_outbox`, without the ":email" suffix (`notification_outbox` does not exist on D1). */
export async function sentKeysWithPrefix(db: Db, prefix: string): Promise<Set<string>> {
  const pattern = likePrefix(prefix);
  const rows = await db
    .select({ key: s.relayOutbox.idempotencyKey })
    .from(s.relayOutbox)
    .where(sql`${s.relayOutbox.idempotencyKey} like ${pattern} escape '\\'`);
  const keys = new Set<string>();
  for (const r of rows) keys.add(r.key.replace(/:email$/, ""));
  return keys;
}

/** Local delivery state by `relay_outbox.idempotency_key` (no network overlay). */
export async function deliveryState(db: Db, keys: string[]): Promise<Map<string, DeliveryState>> {
  const out = new Map<string, DeliveryState>();
  if (keys.length === 0) return out;
  const local = await db
    .select({
      key: s.relayOutbox.idempotencyKey,
      status: s.relayOutbox.status,
      sentAt: s.relayOutbox.sentAt,
      error: s.relayOutbox.lastError,
    })
    .from(s.relayOutbox)
    .where(sql`${s.relayOutbox.idempotencyKey} in (select value from json_each(${JSON.stringify(keys)}))`);
  for (const r of local) {
    out.set(r.key, {
      key: r.key,
      status: r.status,
      sentAt: r.sentAt,
      deliveredAt: null,
      bouncedAt: null,
      complainedAt: null,
      opens: 0,
      error: r.error,
    });
  }
  return out;
}

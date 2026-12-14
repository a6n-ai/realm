import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";

export const LEASE_MS = 120_000;

export type ClaimedRow = { id: string; idempotencyKey: string; recipientEmail: string; stream: string; payload: unknown; attempts: number; event: string | null; leaseAt: number };

/**
 * Due rows are leased in ONE statement: the UPDATE picks and stamps them together, and D1 runs statements one at a time, so two
 * forwarders (queue + cron) never get the same row. The lease is the stamped next_attempt_at; settle() writes only while it still holds.
 */
export async function claimDue(db: Db, limit: number, now = Date.now()): Promise<ClaimedRow[]> {
  const leaseAt = now + LEASE_MS;
  const rows = await db.all<{ id: string; idempotency_key: string; recipient_email: string; stream: string; payload: string; attempts: number; event: string | null }>(sql`
    UPDATE relay_outbox SET next_attempt_at = ${leaseAt}, updated_at = ${now}
    WHERE id IN (SELECT id FROM relay_outbox WHERE status = 'pending' AND next_attempt_at <= ${now} ORDER BY next_attempt_at, id LIMIT ${limit})
    RETURNING id, idempotency_key, recipient_email, stream, payload, attempts, event`);
  return rows.map((r) => ({ id: r.id, idempotencyKey: r.idempotency_key, recipientEmail: r.recipient_email, stream: r.stream, payload: JSON.parse(r.payload), attempts: r.attempts, event: r.event, leaseAt }));
}

export type SettleFields = Partial<{ status: string; attempts: number; lastError: string | null; nextAttemptAt: number; relayMessageId: string; sentAt: number }>;

const COLS: Record<keyof SettleFields, string> = { status: "status", attempts: "attempts", lastError: "last_error", nextAttemptAt: "next_attempt_at", relayMessageId: "relay_message_id", sentAt: "sent_at" };

/** Writes only while this forwarder still holds the lease; a row re-claimed after expiry belongs to its new holder. */
export async function settle(db: Db, row: Pick<ClaimedRow, "id" | "leaseAt">, fields: SettleFields): Promise<boolean> {
  const entries = Object.entries(fields) as [keyof SettleFields, unknown][];
  const set = sql.join([...entries.map(([k, v]) => sql`${sql.raw(COLS[k])} = ${v ?? null}`), sql`updated_at = ${Date.now()}`], sql`, `);
  const done = await db.all<{ id: string }>(sql`UPDATE relay_outbox SET ${set} WHERE id = ${row.id} AND status = 'pending' AND next_attempt_at = ${row.leaseAt} RETURNING id`);
  return done.length > 0;
}

/** Wait until the next pending row is due, null when none is pending. */
export async function nextDueIn(db: Db, now = Date.now()): Promise<number | null> {
  const [r] = await db.all<{ at: number | null }>(sql`SELECT min(next_attempt_at) AS at FROM relay_outbox WHERE status = 'pending'`);
  return r?.at == null ? null : Math.max(0, r.at - now);
}

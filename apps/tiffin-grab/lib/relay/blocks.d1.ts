import { suppressionKind } from "@relay/engine";
import { makePublicId } from "@foundry/database";
import { createLogger } from "@foundry/commons/logger";
import { asc, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { relayRpc, type RelayBlockImportRow, type RelayBlockReason, type RelayBlockSource, type RelayStream } from "./client";

const log = createLogger("relay-blocks");
const IMPORT_BATCH = 500;

export function toRelayReason(reason: string): RelayBlockReason {
  const kind = suppressionKind(reason);
  return kind === "other" ? "manual" : kind;
}

const newBlockId = makePublicId("rel");

/**
 * The statement that queues one block for Relay (Relay owns the suppression lists; TiffinGrab keeps only this queue until Relay answers for the row).
 * Idempotent: the same address, reason, stream and campaign already waiting in the queue is not queued twice. Rides in the caller's batch.
 */
export function queueBlockStmt(e: RelayBlockImportRow): { sql: string; params: unknown[] } {
  return {
    sql: `INSERT INTO relay_block_queue (id, email, reason, stream, source, campaign_ref, campaign_name, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM relay_block_queue WHERE email = ? AND reason = ? AND stream IS ? AND campaign_ref IS ?)`,
    params: [newBlockId(), e.email.trim().toLowerCase(), e.reason, e.stream ?? null, e.source ?? null, e.campaignRef ?? null, e.campaignName ?? null, e.createdAt, e.email.trim().toLowerCase(), e.reason, e.stream ?? null, e.campaignRef ?? null],
  };
}

/** Hands queued block events to Relay, oldest first. Never throws: rows stay queued until Relay answers for them. */
export async function pushBlocks(db: Db, maxBatches = 4): Promise<{ pushed: number; pending: boolean }> {
  let pushed = 0;
  try {
    for (let i = 0; i < maxBatches; i++) {
      const batch = await db.select().from(s.relayBlockQueue).orderBy(asc(s.relayBlockQueue.createdAt), asc(s.relayBlockQueue.id)).limit(IMPORT_BATCH);
      if (!batch.length) return { pushed, pending: false };
      const { accepted, rejected } = await relayRpc().importSuppressions(
        batch.map(({ id: _, ...row }) => ({
          ...row,
          reason: row.reason as RelayBlockReason,
          stream: row.stream as RelayStream | null,
          source: row.source as RelayBlockSource | null,
          // Relay refuses a longer label, and a refused row is a lost block.
          campaignName: row.campaignName?.slice(0, 500) ?? null,
        })),
      );
      const distinct = new Set(rejected.filter((n) => Number.isInteger(n) && n >= 0 && n < batch.length));
      if (distinct.size !== rejected.length || accepted + rejected.length !== batch.length) throw new Error("relay did not answer for every row");
      // A refused row would be refused again and stall the queue; the local block it came from is still in message_suppression.
      if (rejected.length) log.error({ rowIds: rejected.map((n) => String(batch[n]?.id)) }, "relay rejected block rows");
      // One JSON list, not one bound parameter per id: a batch is up to 500 rows and D1 binds at most 100 parameters.
      await db.delete(s.relayBlockQueue).where(sql`${s.relayBlockQueue.id} in (select value from json_each(${JSON.stringify(batch.map((row) => row.id))}))`);
      pushed += accepted;
      if (batch.length < IMPORT_BATCH) return { pushed, pending: false };
    }
  } catch (err) {
    // The name only: a query error message carries its parameters, which are addresses.
    log.warn({ error: err instanceof Error ? err.name : "unknown" }, "relay block push failed");
  }
  return { pushed, pending: true };
}

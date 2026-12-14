import { suppressionKind } from "@relay/engine";
import { makePublicId } from "@foundry/database";
import type { RelayBlockImportRow, RelayBlockReason } from "./client";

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

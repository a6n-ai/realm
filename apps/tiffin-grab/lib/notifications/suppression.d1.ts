// D1 sibling of suppression.ts. Relay owns the suppression lists, so TiffinGrab no longer keeps message_suppression: a bounce or complaint is one
// row in the relay_block_queue (a single statement is atomic, and the queue dedupes), which Relay is handed later.
// Dropped with the local table: the advisory lock and the "a bounce never overwrites a complaint" rule. That precedence is Relay's, applied when
// it imports the block; the queue keeps every distinct reason, so the complaint is still there for it to rank.
import { normalizeAddress } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import { commit } from "@/lib/menu/batch.d1";
import { queueBlockStmt, toRelayReason } from "@/lib/relay/blocks.d1";

/** Keyed on the address: the bounce payload has no user id. All streams: a dead or hostile address must not get receipts either. */
export async function suppressEmailRecipient(db: Db, email: string, reason: string, fx: { now?: number; signal?: () => Promise<void> } = {}): Promise<boolean> {
  const address = normalizeAddress(email);
  await commit(db, [queueBlockStmt({ email: address, reason: toRelayReason(reason), stream: null, source: "ses", createdAt: fx.now ?? Date.now() })], () => new Error("unreachable"));
  await fx.signal?.();
  return true;
}

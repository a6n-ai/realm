import { db } from "@/db/d1/client";
import { drainPending, materializeDue } from "@/lib/notifications/drain.d1";
import { computeNotifyNextAt, earliestPendingAt } from "@/lib/notifications/notify-next.d1";
import { emailViaRelay } from "@/lib/runtime/env";
import { scheduleCampaignWake } from "@/lib/runtime/workflow-wake";
import { forwardRelayOutbox, pushBlocks } from "@/lib/wire/relay-runtime.d1";

/**
 * One notifications tick (Queue consumer and CampaignWake Workflow): expand due campaigns, drain the outbox,
 * then chain the next wake for whichever comes first: the earliest scheduled campaign or the earliest row
 * still pending (a campaign bigger than one tick's budget, or a send awaiting retry). The wake helper keeps
 * it at least a minute out. Recurring/system campaigns have no schedule in code; they send via signalOutbox.
 */
export async function runTick() {
  const materialized = await materializeDue(db);
  const processed = await drainPending(db);
  const relay = emailViaRelay() ? await forwardRelayOutbox() : null;
  const blocks = emailViaRelay() ? await pushBlocks() : null;
  const blocksAt = blocks?.pending ? Date.now() + 60_000 : null;
  const [scheduledAt, pendingAt] = await Promise.all([computeNotifyNextAt(db), earliestPendingAt(db)]);
  const relayAt = relay?.retryAfterMs == null ? null : Date.now() + relay.retryAfterMs;
  const next = [scheduledAt, pendingAt, relayAt, blocksAt].filter((t): t is number => t != null);
  if (next.length) await scheduleCampaignWake(Math.min(...next));
  // The Queue consumer re-delivers its message after this when rows are left pending.
  const due = [pendingAt, relayAt, blocksAt].filter((t): t is number => t != null);
  const retryAfterMs = due.length ? Math.max(0, Math.min(...due) - Date.now()) : null;
  return { materialized, processed, retryAfterMs };
}

import { createLogger } from "@foundry/commons/logger";
import type { Env } from "../../env";
import { depsFor } from "../deps";
import type { Mailer } from "../mail/mailer";
import { forwardOutbox } from "./forward";
import { queueCompletions } from "./completions";
import { queueReminders } from "./reminders";

const log = createLogger("outbox");

// A queue allows delays of 0..43200 s; the floor keeps a failing send from being hammered.
export const MIN_RETRY_S = 30;
export const MAX_RETRY_S = 43_200;

export type OutboxMessage = { at: number };

export const retryDelaySeconds = (dueAt: number, now: number) => Math.min(MAX_RETRY_S, Math.max(MIN_RETRY_S, Math.ceil((dueAt - now) / 1000)));

/**
 * One send tick, run after a request, by the queue and by the cron. When rows are still waiting it leaves one delayed
 * wake-up on the queue; the cron is the backstop if that message is lost. Returns false when the tick itself broke
 * (the rows stay queued).
 */
export async function flushOutbox(env: Env, opts: { mailer?: Mailer; now?: () => number; reminders?: boolean } = {}): Promise<boolean> {
  const now = opts.now ?? Date.now;
  try {
    const { db, mailer } = depsFor(env);
    // Reminders are looked for on the cron only; a request that queued mail does not rescan every order.
    if (opts.reminders) {
      await queueReminders(db, now());
      await queueCompletions(db, now());
    }
    const dueAt = await forwardOutbox(db, opts.mailer ?? mailer(), now);
    if (dueAt !== null) await env.OUTBOX?.send({ at: now() }, { delaySeconds: retryDelaySeconds(dueAt, now()) });
    return true;
  } catch (e) {
    log.error({ error: e instanceof Error ? e.message : String(e) }, "outbox not flushed");
    return false;
  }
}

/** Messages are wake-up signals, not one per row: one tick serves the whole batch. */
export async function consumeOutbox(batch: MessageBatch<OutboxMessage>, env: Env): Promise<void> {
  const ok = await flushOutbox(env);
  for (const m of batch.messages) {
    if (ok) m.ack();
    else m.retry({ delaySeconds: MIN_RETRY_S });
  }
}

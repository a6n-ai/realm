import type { CrmDb } from "../../db/client";
import type { Mailer } from "../mail/mailer";
import { notifyEngine } from "./engine";

/**
 * Sends what is due. Claiming is one statement, so the request, the cron and the queue never send the same row.
 * Returns when the earliest row still waiting is due (null when nothing waits), so the caller can wake itself then.
 */
export async function forwardOutbox(db: CrmDb, mailer: Mailer, now: () => number = Date.now): Promise<number | null> {
  return (await notifyEngine(db, { mailer, now }).flushOutbox()).nextDueAt;
}

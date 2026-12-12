import { createLogger } from "@foundry/commons/logger";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Mailer } from "../mail/mailer";
import type { Details } from "../organization/schemas";
import { readDetails } from "../organization/service";
import type { NotifyEvent, NotifyVars } from "./outbox";
import { loadTemplates } from "./template-service";
import { eventMail, type Template } from "./templates";

const log = createLogger("outbox");
const LEASE_MS = 120_000;
const MAX_ATTEMPTS = 6;
const BATCH = 25;

type Due = {
  id: string;
  organization_id: string;
  event: string;
  idempotency_key: string;
  recipient_id: string;
  recipient_email: string;
  payload: string;
  attempts: number;
};

/**
 * Sends what is due. Claiming is one statement, so the request, the cron and the queue never send the same row.
 * Returns when the earliest row still waiting is due (null when nothing waits), so the caller can wake itself then.
 */
export async function forwardOutbox(db: CrmDb, mailer: Mailer, now: () => number = Date.now): Promise<number | null> {
  const at = now();
  const due = await db.all<Due>(sql`UPDATE relay_outbox SET lease_until = ${at + LEASE_MS} WHERE id IN (
      SELECT id FROM relay_outbox WHERE status = 'pending' AND next_attempt_at <= ${at} AND (lease_until IS NULL OR lease_until <= ${at})
      ORDER BY next_attempt_at LIMIT ${BATCH}
    ) RETURNING id, organization_id, event, idempotency_key, recipient_id, recipient_email, payload, attempts`);
  const kitchens = new Map<string, { details: Details; own: Map<string, Template> }>();

  for (const row of due) {
    try {
      let kitchen = kitchens.get(row.organization_id);
      if (!kitchen) {
        kitchen = { details: await readDetails(db, row.organization_id), own: await loadTemplates(db, row.organization_id) };
        kitchens.set(row.organization_id, kitchen);
      }
      const [c] = await db.all<{ name: string }>(sql`SELECT name FROM customers WHERE id = ${row.recipient_id}`);
      const mail = eventMail(row.event as NotifyEvent, JSON.parse(row.payload) as NotifyVars, { name: c?.name ?? "there", kitchen: kitchen.details }, kitchen.own.get(row.event));
      const sent = await mailer.sendEvent({ to: row.recipient_email, event: row.event, idempotencyKey: row.idempotency_key, ...mail });
      if (sent.status === "failed") throw new Error("Relay could not send it");
      const status = sent.status === "suppressed" ? "suppressed" : "sent";
      await db.run(sql`UPDATE relay_outbox SET status = ${status}, attempts = attempts + 1, sent_at = ${at}, relay_message_id = ${sent.messageId},
        lease_until = NULL, last_error = NULL WHERE id = ${row.id}`);
    } catch (e) {
      const attempts = row.attempts + 1;
      const error = e instanceof Error ? e.message : String(e);
      log.warn({ id: row.id, event: row.event, attempts, error }, "email not sent");
      await db.run(sql`UPDATE relay_outbox SET status = ${attempts >= MAX_ATTEMPTS ? "failed" : "pending"}, attempts = ${attempts},
        next_attempt_at = ${at + 60_000 * 4 ** (attempts - 1)}, lease_until = NULL, last_error = ${error.slice(0, 500)} WHERE id = ${row.id}`);
    }
  }
  const [next] = await db.all<{ at: number | null }>(sql`SELECT min(next_attempt_at) AS at FROM relay_outbox WHERE status = 'pending'`);
  return next?.at ?? null;
}

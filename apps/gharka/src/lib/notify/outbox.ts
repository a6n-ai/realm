import { newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";

export type NotifyEvent =
  | "order_created"
  | "order_cancelled"
  | "payment_received"
  | "refund_issued"
  | "wallet_credited"
  | "holiday_declared"
  | "holiday_removed"
  | "ticket_created"
  | "ticket_reply"
  | "ticket_resolved"
  | "payment_reminder"
  | "renewal_reminder"
  | "order_completed"
  | "sign_in_code"
  | "email_verification_code"
  | "password_reset_code"
  | "staff_invite"
  | "welcome"
  | "password_changed"
  | "announcement";

export type NotifyVars = Record<string, string | number | boolean | string[]>;

/**
 * One customer email, as a statement for the caller's atomic batch. A customer with no address gets
 * none, and a key that is already queued is not queued again. `guard` is for a conditional write:
 * the email only exists if the thing it tells about does.
 */
export function emailStmt(i: { org: string; event: NotifyEvent; key: string; customerId: string; vars: NotifyVars; at: number; guard?: SQL }): SQL {
  return sql`INSERT INTO relay_outbox (id, created_at, organization_id, event, idempotency_key, recipient_id, recipient_email, payload, status, attempts, next_attempt_at)
    SELECT ${newId("rob")}, ${i.at}, ${i.org}, ${i.event}, ${i.key}, c.id, c.email, ${JSON.stringify(i.vars)}, 'pending', 0, ${i.at}
    FROM customers c WHERE c.id = ${i.customerId} AND c.organization_id = ${i.org} AND coalesce(c.email, '') <> '' AND ${i.guard ?? sql`1 = 1`}
    ON CONFLICT (idempotency_key) DO NOTHING`;
}

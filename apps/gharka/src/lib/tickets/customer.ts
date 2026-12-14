import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { readAttachments } from "./attachments";
import { CATEGORY_LABEL, isDone, type OpenTicketInput, type Status, SUBCATEGORIES } from "./schemas";
import { createTicketService, type TicketResult } from "./service";
import type { StoredAttachment } from "./types";

export const MAX_OPEN = 10;

export type MyTicket = { id: string; subject: string; topic: string; category: string; subcategory: string | null; status: "open" | "answered" | "resolved"; lastMessageAt: number };
export type MyTicketDetail = MyTicket & { messages: { id: string; mine: boolean; body: string; attachments: StoredAttachment[]; createdAt: number }[]; canReply: boolean };
export type OpenResult = { ok: true; id: string } | { ok: false; code: "invalid" | "too_many" };

// The customer's words for staff's statuses: a reply from us is what they are waiting to read.
const statusFor = (s: Status): MyTicket["status"] => (isDone(s) ? "resolved" : s === "waiting_on_customer" ? "answered" : "open");

type Row = { id: string; subject: string; category: string; subcategory: string | null; status: Status; last_message_at: number };
const toTicket = (r: Row): MyTicket => ({ id: r.id, subject: r.subject, topic: r.category, category: CATEGORY_LABEL[r.category as keyof typeof CATEGORY_LABEL] ?? "Other", subcategory: SUBCATEGORIES[r.category as keyof typeof SUBCATEGORIES]?.[r.subcategory ?? ""] ?? null, status: statusFor(r.status), lastMessageAt: r.last_message_at });

/** Only this customer's tickets, and only the columns they need: owner, priority and notes stay with staff. */
export async function myTickets(db: CrmDb, org: string, customerId: string): Promise<MyTicket[]> {
  const rows = await db.all<Row>(sql`SELECT id, subject, category, subcategory, status, last_message_at FROM tickets
    WHERE customer_id = ${customerId} AND organization_id = ${org} ORDER BY last_message_at DESC, rowid DESC LIMIT 100`);
  return rows.map(toTicket);
}

export async function myTicket(db: CrmDb, org: string, customerId: string, ticketId: string): Promise<MyTicketDetail | null> {
  const [r] = await db.all<Row>(sql`SELECT id, subject, category, subcategory, status, last_message_at FROM tickets
    WHERE id = ${ticketId} AND customer_id = ${customerId} AND organization_id = ${org}`);
  if (!r) return null;
  const messages = await db.all<{ id: string; author_type: string; body: string; attachments: string | null; created_at: number }>(sql`SELECT id, author_type, body, attachments, created_at FROM ticket_messages
    WHERE ticket_id = ${ticketId} AND organization_id = ${org} AND internal = 0 AND author_type IN ('customer', 'staff') ORDER BY created_at, rowid`);
  return {
    ...toTicket(r),
    canReply: !isDone(r.status),
    messages: messages.map((m) => ({ id: m.id, mine: m.author_type === "customer", body: m.body, attachments: readAttachments(m.attachments), createdAt: m.created_at })),
  };
}

export async function openTicket(
  db: CrmDb,
  org: string,
  customerId: string,
  userId: string,
  input: OpenTicketInput,
  now: () => number = Date.now,
  extra?: { id: string; messageId: string; attachments: StoredAttachment[] },
): Promise<OpenResult> {
  if (input.orderId) {
    const [order] = await db.all(sql`SELECT id FROM orders WHERE id = ${input.orderId} AND customer_id = ${customerId} AND organization_id = ${org}`);
    if (!order) return { ok: false, code: "invalid" };
  }
  const [open] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM tickets WHERE customer_id = ${customerId} AND organization_id = ${org} AND status NOT IN ('resolved', 'closed')`);
  if ((open?.n ?? 0) >= MAX_OPEN) return { ok: false, code: "too_many" };
  const id = extra?.id ?? newId("tkt");
  const at = now();
  await atomic(db, () => [
    sql`INSERT INTO tickets (id, created_at, created_by, updated_at, updated_by, organization_id, customer_id, order_id, subject, category, subcategory, status, priority, owner_id, last_message_at)
      VALUES (${id}, ${at}, ${userId}, ${at}, ${userId}, ${org}, ${customerId}, ${input.orderId ?? null}, ${input.subject}, ${input.category}, ${input.subcategory || null}, 'open', 'normal', NULL, ${at})`,
    sql`INSERT INTO ticket_messages (id, created_at, organization_id, ticket_id, author_type, author_id, internal, body, attachments)
      VALUES (${extra?.messageId ?? newId("tms")}, ${at}, ${org}, ${id}, 'customer', ${userId}, 0, ${input.body}, ${extra?.attachments.length ? JSON.stringify(extra.attachments) : null})`,
  ]);
  return { ok: true, id };
}

/** A customer's answer on their own ticket, through the same write staff typing "what the customer said" uses. */
export async function replyToMine(
  db: CrmDb,
  org: string,
  customerId: string,
  user: { id: string; name: string },
  input: { id: string; body: string },
  now: () => number = Date.now,
  extra?: { messageId: string; attachments: StoredAttachment[] },
): Promise<TicketResult> {
  const [own] = await db.all(sql`SELECT id FROM tickets WHERE id = ${input.id} AND customer_id = ${customerId} AND organization_id = ${org}`);
  if (!own) return { ok: false, code: "not_found" };
  const actor: Actor = { userId: user.id, name: user.name, organizationId: org, role: "customer", permissions: [] };
  return createTicketService(db, org, now).addMessage({ id: input.id, kind: "customer", body: input.body }, actor, extra);
}

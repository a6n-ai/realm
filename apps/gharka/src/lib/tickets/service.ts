import { createTicketCategoryService } from "./categories";
import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import type { Permission } from "../auth/permissions";
import { emailStmt, type NotifyEvent } from "../notify/outbox";
import { createOwnerService } from "../owners/service";
import { pageAt } from "../paging";
import { readAttachments, writeWithUploads } from "./attachments";
import { type CreateTicketInput, isDone, type MessageInput, type Priority, type Status, STATUS_LABEL, type TicketListInput, type TicketTab, type UpdateTicketInput } from "./schemas";
import type { StoredAttachment } from "./types";

export const TICKET_PAGE = 25;

export type TicketRow = {
  id: string;
  subject: string;
  customerId: string;
  customerName: string;
  category: string;
  subcategory: string | null;
  status: Status;
  priority: Priority;
  ownerId: string | null;
  ownerName: string | null;
  lastMessageAt: number;
};
export type TicketMessageRow = { id: string; authorType: "customer" | "staff" | "system"; authorName: string | null; internal: boolean; body: string; attachments: StoredAttachment[]; createdAt: number };
export type TicketDetail = TicketRow & {
  orderId: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  // Whether mail goes out, which a viewer who may not see the address still needs to know.
  hasEmail: boolean;
  createdAt: number;
  closedAt: number | null;
  rating: number | null;
  ratingNote: string | null;
  ratedAt: number | null;
  messages: TicketMessageRow[];
};
export type TicketResult = { ok: true; id: string } | { ok: false; code: "invalid" | "not_found" | "ticket_closed" | "ticket_changed" };

type Raw = Record<string, string | number | null>;
type Changed = { meta: { changes: number } };

const DONE = sql`('resolved', 'closed')`;
const TAB_WHERE: Record<TicketTab, SQL> = {
  open: sql`t.status IN ('open', 'in_progress')`,
  waiting: sql`t.status = 'waiting_on_customer'`,
  resolved: sql`t.status IN ${DONE}`,
  all: sql`1 = 1`,
};

export function createTicketService(db: CrmDb, org: string, now: () => number = Date.now) {
  const owners = createOwnerService(db, org, now);

  const select = sql`SELECT t.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone, u.name AS owner_name
    FROM tickets t JOIN customers c ON c.id = t.customer_id LEFT JOIN users u ON u.id = t.owner_id`;

  const toRow = (r: Raw): TicketRow => ({
    id: r.id as string,
    subject: r.subject as string,
    customerId: r.customer_id as string,
    customerName: r.customer_name as string,
    category: r.category as string,
    subcategory: r.subcategory as string | null,
    status: r.status as Status,
    priority: r.priority as Priority,
    ownerId: r.owner_id as string | null,
    ownerName: r.owner_name as string | null,
    lastMessageAt: r.last_message_at as number,
  });

  const find = async (id: string) =>
    (await db.all<{ status: Status; customerId: string; subject: string }>(sql`SELECT status, customer_id AS customerId, subject FROM tickets WHERE id = ${id} AND organization_id = ${org}`))[0];

  /** A message row, written only while `from` matches, so a status change in between wins. */
  const message = (id: string, ticketId: string, authorType: TicketMessageRow["authorType"], actor: Actor, body: string, internal: boolean, at: number, from: SQL, attachments: StoredAttachment[] = []) =>
    sql`INSERT INTO ticket_messages (id, created_at, organization_id, ticket_id, author_type, author_id, internal, body, attachments)
      SELECT ${id}, ${at}, ${org}, t.id, ${authorType}, ${actor.userId}, ${internal ? 1 : 0}, ${body}, ${attachments.length ? JSON.stringify(attachments) : null}
      FROM tickets t WHERE t.id = ${ticketId} AND t.organization_id = ${org} AND ${from}`;
  // A note may go on a closed ticket; nothing else may.
  const refusal = (ticket: { status: Status } | undefined, kind: MessageInput["kind"]) =>
    !ticket ? { ok: false as const, code: "not_found" as const } : kind !== "note" && isDone(ticket.status) ? { ok: false as const, code: "ticket_closed" as const } : null;
  const written = (messageId: string) => sql`EXISTS (SELECT 1 FROM ticket_messages WHERE id = ${messageId})`;

  const email = (event: NotifyEvent, key: string, customerId: string, vars: Record<string, string>, at: number, guard?: SQL) =>
    emailStmt({ org, event, key, customerId, vars, at, guard });

  return {
    async list(input: TicketListInput): Promise<{ rows: TicketRow[]; page: number; pages: number }> {
      const like = input.q ? `%${input.q.toLowerCase()}%` : null;
      const where = sql`WHERE t.organization_id = ${org} AND ${TAB_WHERE[input.tab]}
        ${input.priority ? sql`AND t.priority = ${input.priority}` : sql``}
        ${input.category ? sql`AND t.category = ${input.category}` : sql``}
        ${like ? sql`AND (lower(t.subject) LIKE ${like} OR lower(c.name) LIKE ${like})` : sql``}`;
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM tickets t JOIN customers c ON c.id = t.customer_id ${where}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, TICKET_PAGE);
      const rows = await db.all<Raw>(sql`${select} ${where} ORDER BY t.last_message_at DESC, t.rowid DESC LIMIT ${TICKET_PAGE} OFFSET ${offset}`);
      return { rows: rows.map(toRow), page, pages };
    },

    async counts(): Promise<Record<TicketTab, number>> {
      const [r] = await db.all<Record<TicketTab, number | null>>(sql`SELECT sum(${TAB_WHERE.open}) AS open, sum(${TAB_WHERE.waiting}) AS waiting,
          sum(${TAB_WHERE.resolved}) AS resolved, count(*) AS "all" FROM tickets t WHERE t.organization_id = ${org}`);
      return { open: r?.open ?? 0, waiting: r?.waiting ?? 0, resolved: r?.resolved ?? 0, all: r?.all ?? 0 };
    },

    async get(id: string, may: readonly Permission[]): Promise<TicketDetail | null> {
      const [r] = await db.all<Raw>(sql`${select} WHERE t.id = ${id} AND t.organization_id = ${org}`);
      if (!r) return null;
      const messages = await db.all<Raw>(sql`SELECT m.*, u.name AS author_name FROM ticket_messages m LEFT JOIN users u ON u.id = m.author_id
        WHERE m.ticket_id = ${id} AND m.organization_id = ${org} ORDER BY m.created_at, m.rowid`);
      return {
        ...toRow(r),
        orderId: r.order_id as string | null,
        customerEmail: may.includes("customer:read") ? (r.customer_email as string | null) : null,
        customerPhone: may.includes("customer:read") ? (r.customer_phone as string | null) : null,
        hasEmail: !!r.customer_email,
        createdAt: r.created_at as number,
        closedAt: r.closed_at as number | null,
        rating: r.rating as number | null,
        ratingNote: r.rating_note as string | null,
        ratedAt: r.rated_at as number | null,
        messages: messages.map((m) => ({
          id: m.id as string,
          authorType: m.author_type as TicketMessageRow["authorType"],
          authorName: m.author_name as string | null,
          internal: m.internal === 1,
          body: m.body as string,
          attachments: readAttachments(m.attachments),
          createdAt: m.created_at as number,
        })),
      };
    },

    /** The staff member who logs it owns it; the first message is what the customer said. */
    async create(input: CreateTicketInput, actor: Actor): Promise<TicketResult> {
      const [customer] = await db.all(sql`SELECT id FROM customers WHERE id = ${input.customerId} AND organization_id = ${org}`);
      if (!customer) return { ok: false, code: "invalid" };
      if (!(await createTicketCategoryService(db, org).accepts(input.category, input.subcategory || null))) return { ok: false, code: "invalid" };
      if (input.orderId) {
        const [order] = await db.all(sql`SELECT id FROM orders WHERE id = ${input.orderId} AND organization_id = ${org} AND customer_id = ${input.customerId}`);
        if (!order) return { ok: false, code: "invalid" };
      }
      const id = newId("tkt");
      const at = now();
      await atomic(db, () => [
        db.run(sql`INSERT INTO tickets (id, created_at, created_by, updated_at, updated_by, organization_id, customer_id, order_id, subject, category, subcategory, status, priority, owner_id, last_message_at)
          VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.customerId}, ${input.orderId ?? null}, ${input.subject}, ${input.category}, ${input.subcategory || null}, 'open', ${input.priority}, ${actor.userId}, ${at})`),
        db.run(message(newId("tms"), id, "customer", actor, input.body, false, at, sql`1 = 1`)),
        db.run(email("ticket_created", `ticket_created:${id}`, input.customerId, { subject: input.subject }, at)),
      ]);
      return { ok: true, id };
    },

    async addMessage(input: MessageInput, actor: Actor, extra?: { messageId: string; attachments: StoredAttachment[] }): Promise<TicketResult> {
      const ticket = await find(input.id);
      const no = refusal(ticket, input.kind);
      if (no) return no;
      const note = input.kind === "note";
      const messageId = extra?.messageId ?? newId("tms");
      const at = now();
      const author = input.kind === "customer" ? "customer" : "staff";
      const [inserted] = (await atomic(db, () => [
        db.run(message(messageId, input.id, author, actor, input.body, note, at, note ? sql`1 = 1` : sql`t.status NOT IN ${DONE}`, extra?.attachments)),
        ...(input.kind === "reply"
          ? [db.run(email("ticket_reply", `ticket_reply:${messageId}`, ticket!.customerId, { subject: ticket!.subject, reply: input.body || "Sent an attachment" }, at, written(messageId)))]
          : []),
        // A reply hands the ticket to the customer, and their answer hands it back.
        db.run(sql`UPDATE tickets SET last_message_at = ${at}, updated_at = ${at}, updated_by = ${actor.userId},
            status = CASE
              WHEN ${input.kind} = 'reply' AND status IN ('open', 'in_progress') THEN 'waiting_on_customer'
              WHEN ${input.kind} = 'customer' AND status = 'waiting_on_customer' THEN 'in_progress'
              ELSE status END
          WHERE id = ${input.id} AND organization_id = ${org} AND ${written(messageId)}`),
      ])) as Changed[];
      return inserted!.meta.changes ? { ok: true, id: messageId } : { ok: false, code: "ticket_closed" };
    },

    /** Refused before any file is stored; the guarded insert still decides a close that lands in between. */
    async addMessageWithFiles(bucket: R2Bucket, input: MessageInput, actor: Actor, form: FormData) {
      const no = refusal(await find(input.id), input.kind);
      return no ?? writeWithUploads(bucket, input.id, form, input.body, (extra) => this.addMessage(input, actor, extra));
    },

    async update(input: UpdateTicketInput, actor: Actor): Promise<TicketResult> {
      const ticket = await find(input.id);
      if (!ticket) return { ok: false, code: "not_found" };
      if (input.ownerId && !(await owners.staff()).some((s) => s.id === input.ownerId)) return { ok: false, code: "invalid" };
      const at = now();
      const mine = sql`id = ${input.id} AND organization_id = ${org}`;
      const touched = sql`updated_at = ${at}, updated_by = ${actor.userId}`;
      const rest = async (): Promise<TicketResult> => {
        // null clears the owner; undefined leaves it alone.
        if (input.priority || input.ownerId !== undefined) {
          await db.run(sql`UPDATE tickets SET ${touched}${input.priority ? sql`, priority = ${input.priority}` : sql``}${input.ownerId !== undefined ? sql`, owner_id = ${input.ownerId}` : sql``} WHERE ${mine}`);
        }
        return { ok: true, id: input.id };
      };
      const next = input.status;
      if (!next || next === ticket.status) return rest();
      const messageId = newId("tms");
      const [inserted] = (await atomic(db, () => [
        db.run(message(messageId, input.id, "system", actor, `Status: ${STATUS_LABEL[ticket.status]} → ${STATUS_LABEL[next]}`, false, at, sql`t.status = ${ticket.status}`)),
        // Keyed on this change, so a reopened ticket that is resolved again mails again.
        ...(next === "resolved" && !isDone(ticket.status) ? [db.run(email("ticket_resolved", `ticket_resolved:${messageId}`, ticket.customerId, { subject: ticket.subject }, at, written(messageId)))] : []),
        db.run(sql`UPDATE tickets SET ${touched}, status = ${next}, last_message_at = ${at},
            closed_at = ${isDone(next) ? sql`coalesce(closed_at, ${at})` : sql`NULL`}
          WHERE ${mine} AND ${written(messageId)}`),
      ])) as Changed[];
      return inserted!.meta.changes ? rest() : { ok: false, code: "ticket_changed" };
    },

    /** What the new-ticket form picks from. */
    async formData(may: readonly Permission[]): Promise<{ customers: { id: string; name: string; phone: string | null }[]; orders: { id: string; customerId: string; planName: string; startDate: string; status: string }[] }> {
      const [customers, orders] = await Promise.all([
        db.all<{ id: string; name: string; phone: string | null }>(sql`SELECT id, name, ${may.includes("customer:read") ? sql`phone` : sql`NULL AS phone`} FROM customers WHERE organization_id = ${org} ORDER BY name COLLATE NOCASE`),
        !may.includes("order:read") ? [] : db.all<{ id: string; customerId: string; planName: string; startDate: string; status: string }>(sql`SELECT o.id, o.customer_id AS customerId, coalesce(p.name, o.plan_key) AS planName, o.start_date AS startDate, o.status
          FROM orders o LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
          WHERE o.organization_id = ${org} ORDER BY o.created_at DESC`),
      ]);
      return { customers, orders };
    },

    staff: () => owners.staff(),
  };
}

import { DAY_MS } from "@foundry/commons/util/dates";
import { ForbiddenError, NotFoundError, ValidationError } from "@foundry/commons";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { makePublicId } from "@foundry/database";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { and, asc, count, desc, eq, gt, gte, inArray, lt, lte, max, or, sql, like, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { Attachment } from "@/db/d1/schema/tickets";
import { ConflictError } from "@/lib/errors";
import { commit, guard, type AuditHook, type Stmt } from "@/lib/menu/batch.d1";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { ONGOING } from "@/lib/orders/status";
import { isStaffRole } from "@/lib/roles";
import { STAFF_TURN_STATUSES, STATUS_LABEL } from "@/lib/support/ticket-status";
import { categoryLabel, isValidPair, subcategoryLabel, type TicketCategoryValue } from "@/lib/support/ticket-taxonomy";
import { orgScope, sees, type Visible } from "@/lib/tenant/org-scope.d1";

export type TicketRow = typeof s.tickets.$inferSelect;
export type TicketStatus = TicketRow["status"];
export type TicketCategory = TicketRow["category"];
export type TicketPriority = TicketRow["priority"];
export type TicketMessageAuthor = (typeof s.ticketMessages.$inferSelect)["authorType"];
export type QueueSortColumn = "subject" | "customer" | "category" | "status" | "owner" | "priority" | "lastMessage" | "created";

/** The signed-in user, resolved by the caller. Staff carry the organizations they may see: there is no way to build a staff actor without them. */
export type TicketActor =
  | { id: string; isStaff: false }
  | { id: string; isStaff: true; /** Holds `ticket:write`. */ canWrite?: boolean; visible: Visible };

export type StaffAlert = { organizationId: string | null; /** Set: one staff member (the owner). Unset: the staff of the organization. */ recipientId?: string; event: string; title: string; body: string; href: string; data: Record<string, unknown>; dedupeKey: string };

/**
 * What the PG service did beside its writes, kept out of the DB code: staff alerts and the live inbox ping (in-app notices and the feed
 * are Relay's on D1), the order look-out flag, and the audit trail.
 */
export type TicketEffects = {
  now?: number;
  defaultOwner?: (actorId: string) => Promise<string | null>;
  defaultOrgId?: () => Promise<string | null>;
  staffAlert?: (a: StaffAlert) => Promise<void>;
  publishInbox?: () => void;
  lookOut?: (orderId: string, subject: string) => Promise<void>;
  clearLookOut?: (orderId: string) => Promise<void>;
  /** Called with a side effect's failure: the ticket is already saved, so a failed flag must not fail the request. */
  onEffectError?: (err: unknown, what: string) => void;
  audit?: AuditHook;
};

export type CreateTicketInput = { subject: string; category: TicketCategory; subcategory: string; body: string; orderId?: string; attachments?: Attachment[] };

// A ticket waiting on staff (open / in_progress) whose last activity is older than this is "overdue". waiting_on_customer never counts.
export const OVERDUE_MS = DAY_MS;

export function computeOverdue(status: string, lastMessageAt: number | null, now: number): boolean {
  if (!(STAFF_TURN_STATUSES as readonly string[]).includes(status)) return false;
  if (lastMessageAt == null) return false;
  return lastMessageAt < now - OVERDUE_MS;
}

const newTicketId = makePublicId("tkt");
const newMessageId = makePublicId("tms");
const changed = () => new ConflictError("This ticket just changed. Reload it and try again.");
const ticketVars = (code: string, subject: string) => ({ ticket: { subject, code } });
const nowOf = (fx: TicketEffects) => fx.now ?? Date.now();
const formatCategoryPair = (category: string, subcategory: string | null) => {
  const sub = subcategoryLabel(category, subcategory);
  return sub ? `${categoryLabel(category)} / ${sub}` : categoryLabel(category);
};
const safely = async (fx: TicketEffects, what: string, fn?: () => Promise<void> | void) => {
  try { await fn?.(); } catch (err) { fx.onEffectError?.(err, what); }
};

async function loadTicket(db: Db, id: string): Promise<TicketRow> {
  const [row] = await db.select().from(s.tickets).where(eq(s.tickets.id, id)).limit(1);
  if (!row) throw new NotFoundError("Ticket not found");
  return row;
}

/** Trust boundary: a customer may only touch their own tickets; staff are limited to their organizations. */
function assertAccess(actor: TicketActor, ticket: TicketRow): void {
  if (actor.isStaff) assertStaffSees(actor.visible, ticket);
  else if (ticket.raisedBy !== actor.id) throw new ForbiddenError();
}

/** Staff see a ticket only inside their organizations; a hidden one reads as not found. A ticket with no organization is visible only to "all". */
function assertStaffSees(visible: Visible, ticket: { organizationId: string | null }): void {
  if (visible === "all") return;
  if (ticket.organizationId == null || !sees(visible, ticket.organizationId)) throw new NotFoundError("Ticket not found");
}

async function staffTicket(db: Db, actor: TicketActor, id: string): Promise<TicketRow> {
  if (!actor.isStaff) throw new ForbiddenError();
  const ticket = await loadTicket(db, id);
  assertStaffSees(actor.visible, ticket);
  return ticket;
}

const messageStmt = (db: Db, ticket: { id: string; organizationId: string | null }, authorId: string, authorType: TicketMessageAuthor, body: string, at: number, attachments?: Attachment[]) => {
  const id = newMessageId();
  return { id, stmt: db.insert(s.ticketMessages).values({ id, ticketId: ticket.id, organizationId: ticket.organizationId, authorId, authorType, body, createdAt: at, ...(attachments?.length ? { attachments } : {}) } as never) };
};

const stillStatus = (id: string, status: string) => guard("EXISTS (SELECT 1 FROM tickets WHERE id = ? AND status = ?)", [id, status]);

async function audited(fx: TicketEffects, id: string, operation: "create" | "update", changes: Record<string, unknown>) {
  await fx.audit?.({ entity: "tickets", entityPublicId: id, operation, changes });
}

/** The ticket and its opening message land in one batch: no ticket without its first message. Staff alert, look-out flag and inbox ping follow. */
export async function createTicket(db: Db, actor: TicketActor, input: CreateTicketInput, fx: TicketEffects = {}): Promise<TicketRow> {
  const subject = (input.subject ?? "").trim();
  const body = (input.body ?? "").trim();
  if (!subject) throw new ValidationError("Subject is required");
  if (!body) throw new ValidationError("Message is required");
  const at = nowOf(fx);

  // A ticket belongs to its order's client; one with no order belongs to the default client.
  let organizationId: string | null = null;
  if (input.orderId != null) {
    // Only the actor's own order: a ticket must not borrow another customer's order (its client, its look-out flag, its details).
    const [o] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(and(eq(s.orders.id, input.orderId), eq(s.orders.userId, actor.id))).limit(1);
    if (!o) throw new NotFoundError("Order not found");
    organizationId = o.organizationId;
  }
  organizationId ??= (await fx.defaultOrgId?.()) ?? null;

  const id = newTicketId();
  const values = {
    id, raisedBy: actor.id, subject, category: input.category, subcategory: input.subcategory,
    currentOwner: (await fx.defaultOwner?.(actor.id)) ?? null, organizationId, createdBy: actor.id, updatedBy: actor.id, createdAt: at, updatedAt: at,
    ...(input.orderId != null ? { orderId: input.orderId } : {}),
  };
  await commit(db, [db.insert(s.tickets).values(values as never), messageStmt(db, { id, organizationId }, actor.id, "customer", body, at, input.attachments).stmt], changed);
  await audited(fx, id, "create", { subject, category: input.category });

  await safely(fx, "staff alert", () => fx.staffAlert?.({ organizationId, event: "ticket_created", title: "New support ticket", body: subject, href: `/dashboard/tickets/${id}`, data: ticketVars(id, subject), dedupeKey: `ticket_created:${id}` }));
  if (input.orderId != null) await safely(fx, "look out flag", () => fx.lookOut?.(input.orderId!, subject));
  await safely(fx, "inbox ping", () => fx.publishInbox?.());
  return loadTicket(db, id);
}

export async function setOpeningAttachments(db: Db, actor: TicketActor, id: string, attachments: Attachment[], fx: TicketEffects = {}): Promise<void> {
  if (attachments.length === 0) return;
  const ticket = await loadTicket(db, id);
  assertAccess(actor, ticket);
  const [opening] = await db.select({ id: s.ticketMessages.id }).from(s.ticketMessages)
    .where(and(eq(s.ticketMessages.ticketId, ticket.id), eq(s.ticketMessages.authorType, "customer"))).orderBy(asc(s.ticketMessages.createdAt), sql`rowid`).limit(1);
  if (!opening) throw new NotFoundError("Opening message not found");
  await db.update(s.ticketMessages).set({ attachments } as never).where(eq(s.ticketMessages.id, opening.id));
}

/** Refuses unless the caller may add to this ticket's thread. Resolved and closed tickets are locked for everyone: staff reopen first. */
export async function assertCanReply(db: Db, actor: TicketActor, id: string, fx: TicketEffects = {}): Promise<TicketRow> {
  const ticket = await loadTicket(db, id);
  assertAccess(actor, ticket);
  if (actor.isStaff && !actor.canWrite) throw new ForbiddenError();
  if (ticket.status === "resolved" || ticket.status === "closed") throw new ForbiddenError("This ticket is closed. Ask staff to reopen it to continue.");
  return ticket;
}

async function hasStaffOwner(db: Db, ticket: TicketRow): Promise<boolean> {
  if (ticket.currentOwner == null) return false;
  const [o] = await db.select({ role: s.users.role, isSystem: s.users.isSystem }).from(s.users).where(eq(s.users.id, ticket.currentOwner)).limit(1);
  return !!o && !o.isSystem && isStaffRole(o.role);
}

/** The statements that hand the ticket to `ownerId` and leave the staff-only note saying who had it before. */
async function ownerStatements(db: Db, ticket: TicketRow, ownerId: string, actorId: string, at: number): Promise<Stmt[]> {
  const ids = ticket.currentOwner ? [ownerId, ticket.currentOwner] : [ownerId];
  const rows = await db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, ids));
  const nameOf = (id: string) => rows.find((r) => r.id === id)?.name ?? null;
  const ownerName = nameOf(ownerId) ?? "staff";
  const previous = ticket.currentOwner ? nameOf(ticket.currentOwner) : null;
  const note = ticket.currentOwner ? (previous ? `Reassigned from ${previous} to ${ownerName}` : `Reassigned to ${ownerName}`) : `Assigned to ${ownerName}`;
  return [
    db.update(s.tickets).set({ currentOwner: ownerId, updatedBy: actorId, updatedAt: at } as never).where(eq(s.tickets.id, ticket.id)),
    messageStmt(db, ticket, actorId, "system", note, at).stmt,
  ];
}

/**
 * One batch: the message, the first-reply owner claim, the customer's email, and the hand-back to the customer (a staff reply on an
 * in-progress ticket). A ticket closed since the read aborts it all. A customer reply alerts the owner (or the staff) through `staffAlert`.
 */
export async function replyToTicket(db: Db, actor: TicketActor, id: string, body: string, attachments: Attachment[] = [], fx: TicketEffects = {}): Promise<void> {
  const ticket = await assertCanReply(db, actor, id, fx);
  const trimmed = (body ?? "").trim();
  if (!trimmed && attachments.length === 0) throw new ValidationError("Message is required");
  const at = nowOf(fx);

  const stmts: Stmt[] = [guard("EXISTS (SELECT 1 FROM tickets WHERE id = ? AND status NOT IN ('resolved', 'closed'))", [ticket.id])];
  // The first staff reply claims a ticket nobody real owns; later replies never move it (reassign does that).
  const claim = actor.isStaff && !(await hasStaffOwner(db, ticket));
  if (claim) stmts.push(...(await ownerStatements(db, ticket, actor.id, actor.id, at)));
  const msg = messageStmt(db, ticket, actor.id, actor.isStaff ? "staff" : "customer", trimmed, at, attachments);
  stmts.push(msg.stmt);
  if (actor.isStaff) {
    stmts.push(...(await noticeStatementsD1(db, {
      event: "ticket_reply", recipientId: ticket.raisedBy, title: "New reply on your ticket", body: trimmed || "Sent an attachment",
      href: `/me/support/${ticket.id}`, data: ticketVars(ticket.id, ticket.subject), dedupeKey: `ticket_reply:${msg.id}`,
    }, { now: at })));
    if (ticket.status === "in_progress") {
      stmts.push(db.update(s.tickets).set({ status: "waiting_on_customer", updatedBy: actor.id, updatedAt: at } as never).where(and(eq(s.tickets.id, ticket.id), eq(s.tickets.status, "in_progress"))));
    }
  }
  await commit(db, stmts, () => new ForbiddenError("This ticket is closed. Ask staff to reopen it to continue."));
  if (actor.isStaff && ticket.status === "in_progress") await audited(fx, ticket.id, "update", { status: "waiting_on_customer" });

  if (!actor.isStaff) {
    const alert = { organizationId: ticket.organizationId, event: "ticket_reply", title: "Customer replied", body: trimmed || "Sent an attachment", href: `/dashboard/tickets/${ticket.id}`, data: ticketVars(ticket.id, ticket.subject), dedupeKey: `ticket_reply:${msg.id}` };
    const owned = ticket.currentOwner != null && (await hasStaffOwner(db, ticket));
    await safely(fx, "staff alert", () => fx.staffAlert?.(owned ? { ...alert, recipientId: ticket.currentOwner! } : alert));
  }
}

export async function changeStatus(db: Db, actor: TicketActor, id: string, toStatus: TicketStatus, fx: TicketEffects = {}): Promise<{ previous: TicketStatus }> {
  const ticket = await staffTicket(db, actor, id);
  const previous = ticket.status;
  if (previous === toStatus) return { previous };
  const isClosed = (st: TicketStatus) => st === "resolved" || st === "closed";
  const closing = isClosed(toStatus);
  const at = nowOf(fx);
  const msg = messageStmt(db, ticket, actor.id, "system", `Status: ${STATUS_LABEL[previous]} → ${STATUS_LABEL[toStatus]}`, at);
  const stmts: Stmt[] = [
    stillStatus(ticket.id, previous),
    db.update(s.tickets).set({ status: toStatus, closedAt: closing ? at : null, updatedBy: actor.id, updatedAt: at } as never).where(eq(s.tickets.id, ticket.id)),
    msg.stmt,
  ];
  if (toStatus === "resolved") {
    stmts.push(...(await noticeStatementsD1(db, {
      event: "ticket_resolved", recipientId: ticket.raisedBy, title: "Your ticket was resolved", body: ticket.subject,
      href: `/me/support/${ticket.id}`, data: ticketVars(ticket.id, ticket.subject), dedupeKey: `ticket_resolved:${ticket.id}:${msg.id}`,
    }, { now: at })));
  }
  await commit(db, stmts, changed);
  await audited(fx, ticket.id, "update", { status: toStatus, closedAt: closing ? at : null });
  if (closing && ticket.orderId != null) await safely(fx, "look out clear", () => fx.clearLookOut?.(ticket.orderId!));
  // Reopening puts the order back on the list its resolve took it off.
  if (!closing && isClosed(previous) && ticket.orderId != null) await safely(fx, "look out flag", () => fx.lookOut?.(ticket.orderId!, ticket.subject));
  return { previous };
}

/** The customer's 1-5 star feedback on their own chat, once staff have resolved it. Re-rating replaces it. */
export async function rateTicket(db: Db, actor: TicketActor, id: string, stars: number, note?: string | null, fx: TicketEffects = {}): Promise<void> {
  const ticket = await loadTicket(db, id);
  assertAccess(actor, ticket);
  if (actor.isStaff) throw new ForbiddenError("Only the customer can rate their chat");
  if (ticket.status !== "resolved" && ticket.status !== "closed") throw new ValidationError("You can rate this chat once it's completed");
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new ValidationError("Pick 1 to 5 stars");
  const trimmed = (note ?? "").trim();
  if (trimmed.length > 1000) throw new ValidationError("Keep the note under 1000 characters");
  const at = nowOf(fx);
  await db.update(s.tickets).set({ rating: stars, ratingNote: trimmed || null, ratedAt: at, updatedBy: actor.id, updatedAt: at } as never).where(eq(s.tickets.id, ticket.id));
  await audited(fx, ticket.id, "update", { rating: stars });
}

/** `ownerId` is already resolved to an assignable staff member; `assertReassign` is the caller's "may reassign" flag check, required, run only for an already-owned ticket. */
export async function assignTicket(db: Db, actor: TicketActor, id: string, ownerId: string, fx: TicketEffects & { assertReassign: () => Promise<void> }): Promise<void> {
  const ticket = await staffTicket(db, actor, id);
  if (ticket.currentOwner) await fx.assertReassign();
  const at = nowOf(fx);
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM tickets WHERE id = ? AND current_owner IS ?)", [ticket.id, ticket.currentOwner]),
    ...(await ownerStatements(db, ticket, ownerId, actor.id, at)),
  ], changed);
  await audited(fx, ticket.id, "update", { currentOwner: ownerId });
}

export async function setPriority(db: Db, actor: TicketActor, id: string, priority: TicketPriority, fx: TicketEffects = {}): Promise<void> {
  const ticket = await staffTicket(db, actor, id);
  const previous = ticket.priority;
  if (previous === priority) return;
  const at = nowOf(fx);
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM tickets WHERE id = ? AND priority = ?)", [ticket.id, previous]),
    db.update(s.tickets).set({ priority, updatedBy: actor.id, updatedAt: at } as never).where(eq(s.tickets.id, ticket.id)),
    messageStmt(db, ticket, actor.id, "system", `Priority: ${previous} → ${priority}`, at).stmt,
  ], changed);
  await audited(fx, ticket.id, "update", { priority });
}

/** Analytics read these columns live, so a reclassified pair shows on the next refresh with no backfill. */
export async function setCategory(db: Db, actor: TicketActor, id: string, category: TicketCategoryValue, subcategory: string, fx: TicketEffects = {}): Promise<void> {
  if (!isValidPair(category, subcategory)) throw new ValidationError("Pick a valid category and sub-category");
  const ticket = await staffTicket(db, actor, id);
  if (ticket.category === category && ticket.subcategory === subcategory) return;
  const at = nowOf(fx);
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM tickets WHERE id = ? AND category = ? AND subcategory IS ?)", [ticket.id, ticket.category, ticket.subcategory]),
    db.update(s.tickets).set({ category, subcategory, updatedBy: actor.id, updatedAt: at } as never).where(eq(s.tickets.id, ticket.id)),
    messageStmt(db, ticket, actor.id, "system", `Category: ${formatCategoryPair(ticket.category, ticket.subcategory)} → ${formatCategoryPair(category, subcategory)}`, at).stmt,
  ], changed);
  await audited(fx, ticket.id, "update", { category, subcategory });
}

export const readTicket = loadTicket;

/** One ticket for whoever may see it. */
export async function readAccessibleTicket(db: Db, actor: TicketActor, id: string, fx: TicketEffects = {}): Promise<TicketRow> {
  const ticket = await loadTicket(db, id);
  assertAccess(actor, ticket);
  return ticket;
}

export async function readTicketForStaff(db: Db, actor: TicketActor, id: string, fx: TicketEffects = {}): Promise<TicketRow> {
  return staffTicket(db, actor, id);
}

/** The customer's recent chats, for the ticket page's side list: only in the clients the viewer sees. */
export async function customerChats(db: Db, raisedBy: string, visible: Visible) {
  return db.select({ publicId: s.tickets.id, subject: s.tickets.subject, status: s.tickets.status, updatedAt: s.tickets.updatedAt })
    .from(s.tickets).where(and(eq(s.tickets.raisedBy, raisedBy), orgScope(s.tickets.organizationId, visible)))
    .orderBy(desc(s.tickets.updatedAt), sql`rowid desc`).limit(30);
}

/** The order the ticket is about; else the customer's latest live one. */
export async function customerOrder(db: Db, ticket: { raisedBy: string; orderId: string | null }, visible: Visible) {
  const [row] = await db
    .select({ publicId: s.orders.id, deploymentId: s.orders.deploymentId, status: s.orders.status, startDate: s.orders.startDate, mealSize: s.mealSizes.name, plan: s.plans.name })
    .from(s.orders)
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(ticket.orderId ? eq(s.orders.id, ticket.orderId) : and(eq(s.orders.userId, ticket.raisedBy), inArray(s.orders.status, [...ONGOING]), orgScope(s.orders.organizationId, visible)))
    .orderBy(desc(s.orders.createdAt), sql`${s.orders}.rowid desc`).limit(1);
  return row;
}

/** `visible` limits the rows to those clients (staff reading one customer's tickets); the customer's own call leaves it off. */
export const listTicketsForCustomer = (db: Db, userId: string, visible?: Visible) =>
  db.select().from(s.tickets).where(visible === undefined ? eq(s.tickets.raisedBy, userId) : and(eq(s.tickets.raisedBy, userId), orgScope(s.tickets.organizationId, visible))).orderBy(desc(s.tickets.createdAt), sql`rowid desc`);

export async function listMessages(db: Db, actor: TicketActor, id: string, fx: TicketEffects = {}) {
  const ticket = await loadTicket(db, id);
  assertAccess(actor, ticket);
  const rows = await db.select().from(s.ticketMessages).where(eq(s.ticketMessages.ticketId, ticket.id)).orderBy(asc(s.ticketMessages.createdAt), sql`rowid`);
  if (actor.isStaff) return rows;
  // Customers never learn which staff member handles them: assignment notes name the owner, and priority is internal. Only status changes stay.
  return rows.filter((m) => m.authorType !== "system" || m.body.startsWith("Status:"));
}

/** The customer's Support badge: each ticket's latest staff reply in the last 30 days (ticket id to ms). */
export async function latestStaffReplies(db: Db, userId: string, now = Date.now()): Promise<Record<string, number>> {
  const rows = await db.select({ id: s.tickets.id, at: max(s.ticketMessages.createdAt) })
    .from(s.ticketMessages).innerJoin(s.tickets, eq(s.tickets.id, s.ticketMessages.ticketId))
    .where(and(eq(s.tickets.raisedBy, userId), eq(s.ticketMessages.authorType, "staff"), gt(s.ticketMessages.createdAt, now - 30 * DAY_MS)))
    .groupBy(s.tickets.id);
  return Object.fromEntries(rows.filter((r) => r.at != null).map((r) => [r.id, Number(r.at)]));
}

/** Everyone who currently owns a ticket, for the queue's owner filter. */
export async function listQueueOwners(db: Db, visible: Visible): Promise<{ publicId: string; name: string }[]> {
  const rows = await db.selectDistinct({ publicId: s.users.id, name: s.users.name })
    .from(s.tickets).innerJoin(s.users, eq(s.tickets.currentOwner, s.users.id)).where(orgScope(s.tickets.organizationId, visible)).orderBy(s.users.name);
  return rows.map((r) => ({ publicId: r.publicId, name: r.name ?? "(no name)" }));
}

/** `range` is the epoch-ms window the caller already parsed. */
export async function statusCounts(db: Db, range: { from?: number; to?: number }, visible: Visible): Promise<{ status: TicketStatus; n: number }[]> {
  return db.select({ status: s.tickets.status, n: count() }).from(s.tickets)
    .where(and(range.from != null ? gte(s.tickets.createdAt, range.from) : undefined, range.to != null ? lte(s.tickets.createdAt, range.to) : undefined, orgScope(s.tickets.organizationId, visible)))
    .groupBy(s.tickets.status);
}

export type QueueRow = {
  publicId: string; subject: string; customerName: string | null; category: TicketCategory; status: TicketStatus; ownerId: string | null;
  ownerName: string | null; priority: TicketPriority; createdAt: number; lastMessageAt: number | null; overdue: boolean;
};

/**
 * The staff queue, server-paged: pills, owner and search filter in SQL so page, total and overdue count describe the same rows.
 * `filter` is the complaint-analytics predicate (plan, meal size, zone, categories ...). The PG `complaintWhere` is bound to the PG
 * tables, so the caller builds this one over the D1 columns until that helper is ported.
 */
export async function listQueuePage(
  db: Db,
  sort: { column: QueueSortColumn; dir: "asc" | "desc" } = { column: "lastMessage", dir: "desc" },
  opts: { page: PageRequest; overdue?: boolean; ownerId?: string; q?: string; visible: Visible; filter?: SQL },
  now = Date.now(),
): Promise<Page<QueueRow> & { overdueCount: number }> {
  const customer = alias(s.users, "customer");
  const owner = alias(s.users, "owner");
  const agg = db.select({ ticketId: s.ticketMessages.ticketId, lastMessageAt: sql<number>`max(${s.ticketMessages.createdAt})`.as("last_message_at") })
    .from(s.ticketMessages).groupBy(s.ticketMessages.ticketId).as("agg");
  const SORT_COL = {
    subject: s.tickets.subject, customer: customer.name, category: s.tickets.category, status: s.tickets.status,
    owner: owner.name, priority: s.tickets.priority, lastMessage: agg.lastMessageAt, created: s.tickets.createdAt,
  } as const;
  const col = SORT_COL[sort.column] ?? agg.lastMessageAt;

  const isOverdue = and(inArray(s.tickets.status, [...STAFF_TURN_STATUSES]), lt(agg.lastMessageAt, now - OVERDUE_MS));
  const q = opts.q?.trim();
  const base = and(
    opts.filter,
    opts.ownerId ? eq(owner.id, opts.ownerId) : undefined,
    orgScope(s.tickets.organizationId, opts.visible),
    // SQLite LIKE ignores ASCII case, as the PG ilike did.
    q ? or(like(s.tickets.subject, `%${q}%`), like(customer.name, `%${q}%`), like(customer.email, `%${q}%`), like(s.tickets.id, `%${q}%`)) : undefined,
  );
  const where = and(base, opts.overdue ? isOverdue : undefined);

  const joined = <T extends { innerJoin: any }>(qb: T) =>
    (qb as any)
      .innerJoin(customer, eq(s.tickets.raisedBy, customer.id))
      .leftJoin(owner, eq(s.tickets.currentOwner, owner.id))
      .leftJoin(agg, eq(agg.ticketId, s.tickets.id))
      .leftJoin(s.orders, eq(s.tickets.orderId, s.orders.id))
      .leftJoin(s.plans, eq(s.orders.planId, s.plans.id))
      .leftJoin(s.deliveryZones, eq(s.orders.zoneId, s.deliveryZones.id));
  const counted = async (w: SQL | undefined): Promise<number> => ((await joined(db.select({ n: sql<number>`cast(count(*) as integer)` }).from(s.tickets).$dynamic()).where(w)) as { n: number }[])[0]!.n;

  const rows = (await joined(db.select({
    publicId: s.tickets.id, subject: s.tickets.subject, customerName: customer.name, category: s.tickets.category, status: s.tickets.status,
    ownerId: owner.id, ownerName: owner.name, priority: s.tickets.priority, createdAt: s.tickets.createdAt, lastMessageAt: agg.lastMessageAt,
  }).from(s.tickets).$dynamic()).where(where).orderBy(...pageOrderD1(sort.dir, col, s.tickets.id)).limit(opts.page.size).offset(pageOffset(opts.page.page, opts.page.size))) as Omit<QueueRow, "overdue">[];
  const [total, overdueCount] = await Promise.all([counted(where), counted(and(base, isOverdue))]);
  return { items: rows.map((r) => ({ ...r, overdue: computeOverdue(r.status, r.lastMessageAt, now) })), page: opts.page.page, size: opts.page.size, total, overdueCount };
}

export async function listForQueue(db: Db, sort: { column: QueueSortColumn; dir: "asc" | "desc" } | undefined, opts: { visible: Visible; filter?: SQL }) {
  return (await listQueuePage(db, sort, { ...opts, page: { page: 0, size: 500 } })).items;
}

export type CustomerTicketRow = Awaited<ReturnType<typeof listTicketsForCustomer>>[number];

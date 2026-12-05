import { orgScope, sees, type Visible } from "@/lib/tenant/org-scope";
import { DAY_MS } from "@foundry/commons/util/dates";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { isStaffRole } from "@/lib/roles";
import { BaseRepository, UpdatableRepository, pageOrder } from "@foundry/database";
import { AuthError, ForbiddenError, NotFoundError, ValidationError, type RoleValue } from "@foundry/commons";
import { and, asc, count, desc, eq, gt, ilike, inArray, lt, max, or, sql, type SQL } from "drizzle-orm";
import { epochBoundsWhere } from "@/lib/list/default-month";
import { alias, type PgSelect } from "drizzle-orm/pg-core";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { db } from "@/db/client";
import { enqueueNotification, enqueueStaffNotification } from "@/lib/notifications/enqueue";
import { deliveryZones, mealSizes, orders, plans, ticketMessages, tickets, users, type Attachment } from "@/db/schema";
import { ONGOING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql";
import { complaintWhere, type ComplaintFilters } from "@/lib/support/complaint-filters";
import { getSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/guards";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { assertReassignAllowed, resolveAssignableOwner } from "@/lib/staff/reassign";
import { publishTicketsInbox } from "@/lib/realtime/publish-inbox";
import { defaultOwner } from "../staff/default-owner";
import { getBrandOrgId } from "../services/organizations.service";
import { clearTicketLookOut, lookOutForTicket } from "@/lib/orders/look-out";
import { SessionBaseService, SessionUpdatableService } from "../services/session-service";
import type { SortState } from "@foundry/design-system/list-sort";
import { createLogger } from "@foundry/commons/logger";
import {
  categoryLabel,
  isValidPair,
  subcategoryLabel,
  type TicketCategoryValue,
} from "@/lib/support/ticket-taxonomy";
import { STAFF_TURN_STATUSES, STATUS_LABEL } from "@/lib/support/ticket-status";

const log = createLogger("tickets.service");

export type TicketStatus = (typeof tickets.status.enumValues)[number];
export type TicketCategory = (typeof tickets.category.enumValues)[number];
export type TicketPriority = (typeof tickets.priority.enumValues)[number];
export type TicketMessageAuthor = (typeof ticketMessages.authorType.enumValues)[number];

export type QueueSortColumn =
  | "subject"
  | "customer"
  | "category"
  | "status"
  | "owner"
  | "priority"
  | "lastMessage"
  | "created";

export type CreateTicketInput = {
  subject: string;
  category: TicketCategory;
  /** Second taxonomy level; validated against the category by the caller. */
  subcategory: string;
  body: string;
  orderId?: bigint;
  /** Optional images on the opening customer message (uploaded after ticket id exists). */
  attachments?: Attachment[];
};

// A ticket waiting on staff (open / in_progress) whose last activity is older
// than this is "overdue" — surfaced in the queue so staff notice stale work.
// waiting_on_customer is waiting on the customer, so it never counts.
export const OVERDUE_MS = DAY_MS;

export function computeOverdue(status: string, lastMessageAt: number | null, now: number): boolean {
  if (!(STAFF_TURN_STATUSES as readonly string[]).includes(status)) return false;
  if (lastMessageAt == null) return false;
  return lastMessageAt < now - OVERDUE_MS;
}

// Same rule as assertOrderVisible: a ticket with no organization counts only for "all".
const visibleWhere = (visible: Visible): SQL | undefined => orgScope(tickets.organizationId, visible);

// A ticket belongs to its order's franchise; one with no order belongs to the brand org (as inquiries do).
async function ticketOrgId(orderId: bigint | undefined): Promise<string | null> {
  if (orderId != null) {
    const [o] = await db.select({ organizationId: orders.organizationId }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (o?.organizationId) return o.organizationId;
  }
  return getBrandOrgId();
}

/** Staff see a ticket only inside their organizations; a hidden one reads as not found. */
async function assertStaffSees(ticket: { organizationId: string | null }): Promise<void> {
  const visible = await resolveSessionVisibleOrgIds(await getSession());
  if (visible === "all") return;
  if (ticket.organizationId == null || !sees(visible, ticket.organizationId)) throw new NotFoundError("Ticket not found");
}

const ticketVars = (code: string, subject: string) => ({ ticket: { subject, code } });

type Actor = { id: bigint; role: RoleValue; isStaff: boolean };


function formatCategoryPair(category: string, subcategory: string | null): string {
  const cat = categoryLabel(category);
  const sub = subcategoryLabel(category, subcategory);
  return sub ? `${cat} / ${sub}` : cat;
}

class TicketsService extends SessionUpdatableService<typeof tickets> {
  // Resolve the acting user (internal id + role). Throws when unauthenticated —
  // every entry point needs a known actor (customer or staff).
  private async actor(): Promise<Actor> {
    const session = await getSession();
    const id = await this.currentUserId();
    if (!session || id == null) throw new AuthError();
    const role = session.user.role as RoleValue;
    const isStaff = isStaffRole(role) && (await can({ ticket: ["read"] }));
    return { id, role, isStaff };
  }

  // Trust boundary: a customer may only touch their own tickets; staff bypass via
  // role. Every customer-facing read/reply routes through this.
  private async assertAccess(ticket: typeof tickets.$inferSelect): Promise<Actor> {
    const actor = await this.actor();
    if (actor.isStaff) await assertStaffSees(ticket);
    else if (ticket.raisedBy !== actor.id) throw new ForbiddenError();
    return actor;
  }

  /** A staff-only operation's actor and ticket, refusing tickets outside the caller's orgs. */
  private async staffTicket(publicId: string): Promise<{ actor: Actor; ticket: typeof tickets.$inferSelect }> {
    const actor = await this.assertStaff();
    const ticket = await this.read(publicId);
    await assertStaffSees(ticket);
    return { actor, ticket };
  }

  /** One ticket for whoever may see it. `read` alone checks nothing: never hand it a visitor's id. */
  async readAccessible(publicId: string): Promise<typeof tickets.$inferSelect> {
    const ticket = await this.read(publicId);
    await this.assertAccess(ticket);
    return ticket;
  }

  async readForStaff(publicId: string): Promise<typeof tickets.$inferSelect> {
    return (await this.staffTicket(publicId)).ticket;
  }

  /** The customer's recent chats, for the ticket page's side list: only in the franchises the viewer sees. */
  async customerChats(raisedBy: bigint, visible: Visible) {
    return db
      .select({ publicId: tickets.publicId, subject: tickets.subject, status: tickets.status, updatedAt: tickets.updatedAt })
      .from(tickets)
      .where(and(eq(tickets.raisedBy, raisedBy), visibleWhere(visible)))
      .orderBy(desc(tickets.updatedAt))
      .limit(30);
  }

  /** The order the ticket is about; else the customer's latest live one. */
  async customerOrder(ticket: { raisedBy: bigint; orderId: bigint | null }, visible: Visible) {
    const [row] = await db
      .select({ publicId: orders.publicId, deploymentId: orders.deploymentId, status: orders.status, startDate: orders.startDate, mealSize: mealSizes.name, plan: plans.name })
      .from(orders)
      .innerJoin(mealSizes, eq(mealSizes.id, orders.mealSizeId))
      .innerJoin(plans, eq(plans.id, orders.planId))
      // A ticket's own order needs no second filter: the caller has already been let into the ticket.
      .where(ticket.orderId ? eq(orders.id, ticket.orderId) : and(eq(orders.userId, ticket.raisedBy), orderStatusIn(ONGOING), orgScope(orders.organizationId, visible)))
      .orderBy(desc(orders.createdAt))
      .limit(1);
    return row;
  }

  // Cheap access gate for callers (e.g. realtime authz) that only need to know
  // whether the caller may read this ticket, not its contents.
  async assertReadable(publicId: string): Promise<void> {
    const ticket = await this.read(publicId);
    await this.assertAccess(ticket);
  }

  private async assertStaff(): Promise<Actor> {
    const actor = await this.actor();
    if (!actor.isStaff) throw new ForbiddenError();
    return actor;
  }

  private message(
    ticket: { id: bigint; organizationId: string | null },
    authorId: bigint,
    authorType: TicketMessageAuthor,
    body: string,
    attachments?: Attachment[],
  ) {
    return ticketMessagesService.create({
      ticketId: ticket.id,
      organizationId: ticket.organizationId,
      authorId,
      authorType,
      body,
      ...(attachments && attachments.length ? { attachments } : {}),
    });
  }

  async create(input: CreateTicketInput): Promise<typeof tickets.$inferSelect> {
    const actor = await this.actor();
    const subject = (input.subject ?? "").trim();
    const body = (input.body ?? "").trim();
    if (!subject) throw new ValidationError("Subject is required");
    if (!body) throw new ValidationError("Message is required");

    const ticket = await super.create({
      raisedBy: actor.id,
      subject,
      category: input.category,
      subcategory: input.subcategory,
      currentOwner: await defaultOwner(actor.id, "ticket"),
      organizationId: await ticketOrgId(input.orderId),
      ...(input.orderId != null ? { orderId: input.orderId } : {}),
    });
    await this.message(ticket, actor.id, "customer", body, input.attachments);
    await db.transaction((tx) => enqueueStaffNotification(tx, {
      organizationId: ticket.organizationId,
      event: "ticket_created",
      title: "New support ticket",
      body: subject,
      href: `/dashboard/tickets/${ticket.publicId}`,
      data: ticketVars(ticket.publicId, subject),
      dedupeKey: `ticket_created:${ticket.publicId}`,
    }));
    // The ticket is already saved; a failed flag must not make the customer submit it twice.
    if (input.orderId != null) await lookOutForTicket(input.orderId, subject).catch((err) => log.error({ err, ticket: ticket.publicId }, "look out flag failed"));
    // Fan-out to staff SSE so sidebar dots / queue refresh without polling.
    publishTicketsInbox();
    return ticket;
  }

  /** Attach images to the opening customer message (create uploads after the ticket row exists). */
  async setOpeningAttachments(publicId: string, attachments: Attachment[]): Promise<void> {
    if (attachments.length === 0) return;
    const ticket = await this.read(publicId);
    await this.assertAccess(ticket);
    const [opening] = await db
      .select()
      .from(ticketMessages)
      .where(and(eq(ticketMessages.ticketId, ticket.id), eq(ticketMessages.authorType, "customer")))
      .orderBy(asc(ticketMessages.createdAt))
      .limit(1);
    if (!opening) throw new NotFoundError("Opening message not found");
    await db.update(ticketMessages).set({ attachments }).where(eq(ticketMessages.id, opening.id));
  }

  /** Refuses unless the caller may add to this ticket's thread. Call it before storing anything for a reply. */
  async assertCanReply(publicId: string): Promise<{ ticket: typeof tickets.$inferSelect; actor: Actor }> {
    const ticket = await this.read(publicId);
    const actor = await this.assertAccess(ticket);
    if (actor.isStaff && !(await can({ ticket: ["write"] }))) throw new ForbiddenError();

    // Resolved/closed tickets are locked for everyone (customer and staff).
    // Staff must reopen (changeStatus → open) before the thread resumes.
    if (ticket.status === "resolved" || ticket.status === "closed") {
      throw new ForbiddenError("This ticket is closed. Ask staff to reopen it to continue.");
    }
    return { ticket, actor };
  }

  async reply(publicId: string, body: string, attachments: Attachment[] = []): Promise<void> {
    const { ticket, actor } = await this.assertCanReply(publicId);

    const trimmed = (body ?? "").trim();
    if (!trimmed && attachments.length === 0) throw new ValidationError("Message is required");

    // The first staff reply claims a ticket nobody real owns; later replies never move it (reassign does that).
    if (actor.isStaff && !(await this.hasStaffOwner(ticket))) await this.setOwner(ticket, actor.id, actor.id);

    const authorType: TicketMessageAuthor = actor.isStaff ? "staff" : "customer";
    const msg = await this.message(ticket, actor.id, authorType, trimmed, attachments);
    const note = { event: "ticket_reply" as const, title: "New reply on your ticket", body: trimmed || "Sent an attachment", data: ticketVars(ticket.publicId, ticket.subject), dedupeKey: `ticket_reply:${msg.publicId}` };
    await db.transaction(async (tx) => {
      if (actor.isStaff) {
        await enqueueNotification(tx, { ...note, recipientId: ticket.raisedBy, href: `/me/support/${ticket.publicId}` });
        return;
      }
      const staffNote = { ...note, title: "Customer replied", channels: ["in_app" as const], href: `/dashboard/tickets/${ticket.publicId}` };
      if (ticket.currentOwner != null && (await this.hasStaffOwner(ticket))) await enqueueNotification(tx, { ...staffNote, recipientId: ticket.currentOwner });
      else await enqueueStaffNotification(tx, { ...staffNote, organizationId: ticket.organizationId });
    });

    // A staff reply on an in-progress ticket hands the ball back to the customer.
    if (actor.isStaff && ticket.status === "in_progress") {
      await this.update(publicId, { status: "waiting_on_customer" });
    }
  }

  async changeStatus(publicId: string, toStatus: TicketStatus): Promise<{ previous: TicketStatus }> {
    const { actor, ticket } = await this.staffTicket(publicId);
    const previous = ticket.status as TicketStatus;
    if (previous === toStatus) return { previous };
    const isClosed = (s: TicketStatus) => s === "resolved" || s === "closed";
    const closing = isClosed(toStatus);
    await this.update(publicId, { status: toStatus, closedAt: closing ? Date.now() : null });
    const statusMsg = await this.message(ticket, actor.id, "system", `Status: ${STATUS_LABEL[previous]} → ${STATUS_LABEL[toStatus]}`);
    if (toStatus === "resolved") {
      await db.transaction((tx) => enqueueNotification(tx, {
        event: "ticket_resolved",
        recipientId: ticket.raisedBy,
        title: "Your ticket was resolved",
        body: ticket.subject,
        href: `/me/support/${ticket.publicId}`,
        data: ticketVars(ticket.publicId, ticket.subject),
        dedupeKey: `ticket_resolved:${ticket.publicId}:${statusMsg.publicId}`,
      }));
    }
    if (closing && ticket.orderId != null) await clearTicketLookOut(ticket.orderId).catch((err) => log.error({ err, ticket: publicId }, "look out clear failed"));
    // Reopening puts the order back on the list its resolve took it off.
    if (!closing && isClosed(previous) && ticket.orderId != null) await lookOutForTicket(ticket.orderId, ticket.subject).catch((err) => log.error({ err, ticket: publicId }, "look out flag failed"));
    return { previous };
  }

  /** The customer's 1-5 star feedback on their own chat, once staff have resolved it. Re-rating replaces it. */
  async rate(publicId: string, stars: number, note?: string | null): Promise<void> {
    const ticket = await this.read(publicId);
    const actor = await this.assertAccess(ticket);
    if (actor.isStaff) throw new ForbiddenError("Only the customer can rate their chat");
    if (ticket.status !== "resolved" && ticket.status !== "closed") {
      throw new ValidationError("You can rate this chat once it's completed");
    }
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new ValidationError("Pick 1 to 5 stars");
    const trimmed = (note ?? "").trim();
    if (trimmed.length > 1000) throw new ValidationError("Keep the note under 1000 characters");
    await this.update(publicId, { rating: stars, ratingNote: trimmed || null, ratedAt: Date.now() });
  }

  async assign(publicId: string, ownerId: string): Promise<void> {
    const { actor, ticket } = await this.staffTicket(publicId);
    // The flag only gates REASSIGNMENT of an already-owned ticket; first-time
    // assignment of an unowned ticket stays open to any staff member.
    if (ticket.currentOwner) await assertReassignAllowed();
    const owner = await resolveAssignableOwner(ownerId);
    await this.setOwner(ticket, owner.id, actor.id);
  }

  private async hasStaffOwner(ticket: typeof tickets.$inferSelect): Promise<boolean> {
    if (ticket.currentOwner == null) return false;
    const [o] = await db.select({ role: users.role, isSystem: users.isSystem }).from(users).where(eq(users.id, ticket.currentOwner)).limit(1);
    return !!o && !o.isSystem && isStaffRole(o.role);
  }

  /** Hands the ticket to `ownerId` and leaves the staff-only note saying who had it before. */
  private async setOwner(ticket: typeof tickets.$inferSelect, ownerId: bigint, actorId: bigint): Promise<void> {
    const ids = ticket.currentOwner ? [ownerId, ticket.currentOwner] : [ownerId];
    const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids));
    const nameOf = (id: bigint) => rows.find((r) => r.id === id)?.name ?? null;
    const ownerName = nameOf(ownerId) ?? "staff";
    const previousOwnerName = ticket.currentOwner ? nameOf(ticket.currentOwner) : null;

    await this.update(ticket.publicId, { currentOwner: ownerId });
    const message = ticket.currentOwner
      ? previousOwnerName
        ? `Reassigned from ${previousOwnerName} to ${ownerName}`
        : `Reassigned to ${ownerName}`
      : `Assigned to ${ownerName}`;
    await this.message(ticket, actorId, "system", message);
  }

  async setPriority(publicId: string, priority: TicketPriority): Promise<void> {
    const { actor, ticket } = await this.staffTicket(publicId);
    const previous = ticket.priority as TicketPriority;
    if (previous === priority) return;
    await this.update(publicId, { priority });
    await this.message(ticket, actor.id, "system", `Priority: ${previous} → ${priority}`);
  }

  /** Analytics read these columns live, so a reclassified pair shows on the next refresh with no backfill. */
  async setCategory(
    publicId: string,
    category: TicketCategoryValue,
    subcategory: string,
  ): Promise<void> {
    if (!isValidPair(category, subcategory)) {
      throw new ValidationError("Pick a valid category and sub-category");
    }
    const { actor, ticket } = await this.staffTicket(publicId);
    if (ticket.category === category && ticket.subcategory === subcategory) return;

    const before = formatCategoryPair(ticket.category, ticket.subcategory);
    const after = formatCategoryPair(category, subcategory);
    await this.update(publicId, { category, subcategory });
    await this.message(ticket, actor.id, "system", `Category: ${before} → ${after}`);
  }

  async listForCustomer(userId: bigint) {
    return db
      .select()
      .from(tickets)
      .where(eq(tickets.raisedBy, userId))
      .orderBy(desc(tickets.createdAt));
  }

  async listMessages(publicId: string) {
    const ticket = await this.read(publicId);
    const actor = await this.assertAccess(ticket);
    const rows = await db
      .select()
      .from(ticketMessages)
      .where(eq(ticketMessages.ticketId, ticket.id))
      .orderBy(asc(ticketMessages.createdAt));
    if (actor.isStaff) return rows;
    // Customers never learn which staff member handles them: assignment notes name the
    // owner, and priority is internal. Only status changes stay; replies read "Support".
    return rows.filter((m) => m.authorType !== "system" || m.body.startsWith("Status:"));
  }

  /**
   * `filters` uses the SAME shape complaint analytics filters on, so every chart
   * and metric there can deep-link into this queue and land on exactly the
   * tickets it counted.
   */
  /** Everyone who currently owns a ticket, for the queue's owner filter. */
  /** The customer's Support badge: each of their tickets' latest staff reply in the last 30 days
   * (ticket publicId → ms). The browser compares it with when the customer last opened that ticket. */
  async latestStaffReplies(userId: bigint, now = Date.now()): Promise<Record<string, number>> {
    const rows = await db
      .select({ id: tickets.publicId, at: max(ticketMessages.createdAt) })
      .from(ticketMessages)
      .innerJoin(tickets, eq(tickets.id, ticketMessages.ticketId))
      .where(and(eq(tickets.raisedBy, userId), eq(ticketMessages.authorType, "staff"), gt(ticketMessages.createdAt, now - 30 * DAY_MS)))
      .groupBy(tickets.publicId);
    return Object.fromEntries(rows.filter((r) => r.at != null).map((r) => [r.id, Number(r.at)]));
  }

  async listQueueOwners(visible: Visible): Promise<{ publicId: string; name: string }[]> {
    const rows = await db
      .selectDistinct({ publicId: users.publicId, name: users.name })
      .from(tickets)
      .innerJoin(users, eq(tickets.currentOwner, users.id))
      .where(visibleWhere(visible))
      .orderBy(users.name);
    return rows.map((r) => ({ publicId: r.publicId, name: r.name ?? "(no name)" }));
  }

  /** Tickets created in the range, per status, within the caller's orgs. */
  async statusCounts(range: { from?: string; to?: string }, visible: Visible): Promise<{ status: TicketStatus; n: number }[]> {
    return db
      .select({ status: tickets.status, n: count() })
      .from(tickets)
      .where(and(epochBoundsWhere(tickets.createdAt, range), visibleWhere(visible)))
      .groupBy(tickets.status);
  }

  async listForQueue(
    sort: SortState<QueueSortColumn> = { column: "lastMessage", dir: "desc" },
    filters: ComplaintFilters | undefined,
    visible: Visible,
  ) {
    return (await this.listQueuePage(sort, filters, { page: { page: 0, size: 500 }, visible })).items;
  }

  /**
   * The staff queue, server-paged. Status pills, owner and search all filter in
   * SQL so the page, its total and the overdue count describe the same rows.
   * `overdue` is not a stored status: open / in_progress with stale activity.
   */
  async listQueuePage(
    sort: SortState<QueueSortColumn> = { column: "lastMessage", dir: "desc" },
    filters: ComplaintFilters | undefined,
    opts: { page: PageRequest; overdue?: boolean; ownerId?: string; q?: string; visible: Visible },
  ): Promise<Page<QueueRow> & { overdueCount: number }> {
    const customer = alias(users, "customer");
    const owner = alias(users, "owner");

    const agg = db
      .select({
        ticketId: ticketMessages.ticketId,
        lastMessageAt: sql<number>`max(${ticketMessages.createdAt})`.as("last_message_at"),
      })
      .from(ticketMessages)
      .groupBy(ticketMessages.ticketId)
      .as("agg");

    const SORT_COL = {
      subject: tickets.subject,
      customer: customer.name,
      category: tickets.category,
      status: tickets.status,
      owner: owner.name,
      priority: tickets.priority,
      lastMessage: agg.lastMessageAt,
      created: tickets.createdAt,
    } as const;
    const col = SORT_COL[sort.column] ?? agg.lastMessageAt;

    const now = Date.now();
    const isOverdue = and(
      inArray(tickets.status, [...STAFF_TURN_STATUSES]),
      lt(agg.lastMessageAt, now - OVERDUE_MS),
    );
    const q = opts.q?.trim();
    const base = and(
      filters ? complaintWhere(filters, { complaintsOnly: false }) : undefined,
      opts.ownerId ? eq(owner.publicId, opts.ownerId) : undefined,
      visibleWhere(opts.visible),
      q
        ? or(ilike(tickets.subject, `%${q}%`), ilike(customer.name, `%${q}%`), ilike(customer.email, `%${q}%`), ilike(tickets.publicId, `%${q}%`))
        : undefined,
    );
    const where = and(base, opts.overdue ? isOverdue : undefined);

    // Joined even when unfiltered so the plan/zone predicates can reference
    // them; left joins keep tickets with no linked order in the queue.
    const withJoins = <T extends PgSelect>(qb: T) =>
      qb
        .innerJoin(customer, eq(tickets.raisedBy, customer.id))
        .leftJoin(owner, eq(tickets.currentOwner, owner.id))
        .leftJoin(agg, eq(agg.ticketId, tickets.id))
        .leftJoin(orders, eq(tickets.orderId, orders.id))
        .leftJoin(plans, eq(orders.planId, plans.id))
        .leftJoin(deliveryZones, eq(orders.zoneId, deliveryZones.id));
    const counted = (w: SQL | undefined) =>
      withJoins(db.select({ n: sql<number>`cast(count(*) as int)` }).from(tickets).$dynamic()).where(w);

    const [rows, [{ n: total }], [{ n: overdueCount }]] = await Promise.all([
      withJoins(
        db
          .select({
            publicId: tickets.publicId,
            subject: tickets.subject,
            customerName: customer.name,
            category: tickets.category,
            status: tickets.status,
            ownerId: owner.publicId,
            ownerName: owner.name,
            priority: tickets.priority,
            createdAt: tickets.createdAt,
            lastMessageAt: agg.lastMessageAt,
          })
          .from(tickets)
          .$dynamic(),
      )
        .where(where)
        .orderBy(...pageOrder(sort.dir, col, tickets.id))
        .limit(opts.page.size)
        .offset(pageOffset(opts.page.page, opts.page.size)),
      counted(where),
      counted(and(base, isOverdue)),
    ]);

    return {
      items: rows.map((r) => ({ ...r, overdue: computeOverdue(r.status, r.lastMessageAt, now) })),
      page: opts.page.page,
      size: opts.page.size,
      total,
      overdueCount,
    };
  }
}

const repo = new UpdatableRepository(db, tickets, tickets.publicId, tickets.id);
export const ticketsService = new TicketsService(repo);

const ticketMessagesService = new SessionBaseService(
  new BaseRepository(db, ticketMessages, ticketMessages.publicId, ticketMessages.id),
);

export type QueueRow = {
  publicId: string;
  subject: string;
  customerName: string | null;
  category: TicketCategory;
  status: TicketStatus;
  ownerId: string | null;
  ownerName: string | null;
  priority: TicketPriority;
  createdAt: number;
  lastMessageAt: number | null;
  overdue: boolean;
};
export type CustomerTicketRow = Awaited<ReturnType<TicketsService["listForCustomer"]>>[number];

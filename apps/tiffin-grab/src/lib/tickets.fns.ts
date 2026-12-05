import { createServerFn } from "@tanstack/react-start";
import { NotFoundError } from "@foundry/commons";
import { parseSort } from "@foundry/design-system/list-sort";
import { eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { z } from "zod";
import { parseFilterState } from "@/components/ds";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { withDefaultMonth, withListDates } from "@/lib/list/default-month";
import { ticketsListHref } from "@/lib/list/tickets-drill";
import { getAppSettings } from "@/lib/settings";
import { listAssignableStaff } from "@/lib/staff/assignable-staff";
import { canReassign } from "@/lib/staff/reassign";
import { parseComplaintFilters, type ComplaintSearchParams } from "@/lib/support/complaint-filters";
import { getSupportHours } from "@/lib/support/support-hours-settings";
import { withAttachmentViews } from "@/lib/support/ticket-attachments";
import { DONE_STATUSES, OPEN_STATUSES } from "@/lib/support/ticket-status";
import { ticketsService, type TicketPriority, type TicketStatus } from "@/lib/support/tickets.service";
import { guard } from "./guarded";

const SORT_COLUMNS = ["subject", "customer", "category", "status", "owner", "priority", "lastMessage", "created"] as const;

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadTicketQueue = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ ticket: ["read"] });
    const search = data as { sort?: string; dir?: string; q?: string; owner?: string; page?: string; size?: string } & ComplaintSearchParams;
    // The cards are the date-range overview; the list's text search spans all dates.
    const cardQuery = await withDefaultMonth(search);
    const listQuery = await withListDates(search);
    const sort = parseSort(listQuery, SORT_COLUMNS, { column: "lastMessage", dir: "desc" });
    // The pills put "all" / "overdue" in ?status=; neither is a stored status.
    const overdue = listQuery.status === "overdue";
    const status = listQuery.status === "all" || overdue ? undefined : listQuery.status;
    const filters = parseComplaintFilters({ ...listQuery, status });
    const { page } = parseFilterState([], listQuery);
    const visible = await resolveSessionVisibleOrgIds(await getSession());
    const maySetHours = await can({ settings: ["write"] });
    const [cardCounts, cardOverdue, statusCounts, result, owners, supportHours] = await Promise.all([
      ticketsService.statusCounts(cardQuery, visible),
      ticketsService.listQueuePage(undefined, parseComplaintFilters({ from: cardQuery.from, to: cardQuery.to }), { page: { page: 0, size: 1 }, visible }),
      ticketsService.statusCounts(listQuery, visible),
      ticketsService.listQueuePage(sort, filters, { page, overdue, ownerId: listQuery.owner, q: listQuery.q, visible }),
      ticketsService.listQueueOwners(visible),
      maySetHours ? getSupportHours() : null,
    ]);
    const countOf = (...statuses: string[]) => cardCounts.filter((r) => statuses.includes(r.status)).reduce((sum, r) => sum + r.n, 0);
    const href = (value?: string) => ticketsListHref(cardQuery, value ? { status: value } : {});
    return {
      supportHours,
      stats: {
        created: { value: countOf(...OPEN_STATUSES, ...DONE_STATUSES), href: href() },
        open: { value: countOf(...OPEN_STATUSES), href: href(OPEN_STATUSES.join(",")) },
        waiting: { value: countOf("waiting_on_customer"), href: href("waiting_on_customer") },
        overdue: { value: cardOverdue.overdueCount, href: href("overdue") },
        resolved: { value: countOf(...DONE_STATUSES), href: href(DONE_STATUSES.join(",")) },
      },
      list: {
        rows: result.items,
        total: result.total,
        page: page.page,
        size: page.size,
        overdueCount: result.overdueCount,
        owners,
        statusCounts,
        sort,
      },
    };
  });

async function readable(id: string) {
  try {
    return await ticketsService.readForStaff(id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export const loadTicket = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await guard({ ticket: ["read"] });
    const ticket = await readable(data);
    const [seesCustomer, seesOrders, mayReassign] = await Promise.all([can({ customer: ["read"] }), can({ order: ["read"] }), canReassign()]);
    const visible = await resolveSessionVisibleOrgIds(await getSession());
    const [messages, { timezone }, chats, staff, owners, customers, order] = await Promise.all([
      ticketsService.listMessages(data),
      getAppSettings(),
      ticketsService.customerChats(ticket.raisedBy, visible),
      mayReassign ? listAssignableStaff() : [],
      ticket.currentOwner ? db.select({ publicId: users.publicId, name: users.name }).from(users).where(eq(users.id, ticket.currentOwner)) : [],
      seesCustomer
        ? db
            .select({ publicId: users.publicId, name: users.name, email: users.email, phone: users.phone, addressLine: users.addressLine, city: users.city, postalCode: users.postalCode })
            .from(users)
            .where(eq(users.id, ticket.raisedBy))
            .limit(1)
        : [],
      seesOrders ? ticketsService.customerOrder(ticket, visible) : undefined,
    ]);
    const withHref = await withAttachmentViews(messages, `tickets/${ticket.publicId}`);
    const authorIds = [...new Set(messages.map((m) => m.authorId))];
    const names = new Map((authorIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, authorIds)) : []).map((u) => [u.id, u.name]));
    return {
      ticket: {
        publicId: ticket.publicId,
        subject: ticket.subject,
        status: ticket.status as TicketStatus,
        priority: ticket.priority as TicketPriority,
        category: ticket.category,
        subcategory: ticket.subcategory,
        rating: ticket.rating,
        ratingNote: ticket.ratingNote,
        aboutOrder: ticket.orderId != null,
      },
      timezone,
      owner: owners[0] ?? null,
      staff,
      mayReassign,
      messages: withHref.map((m) => ({
        publicId: m.publicId,
        authorType: m.authorType,
        staffName: m.authorType === "staff" ? (names.get(m.authorId) ?? "Staff") : null,
        body: m.body,
        createdAt: m.createdAt,
        attachments: m.attachments,
      })),
      // Absent, not empty, for a viewer without the permission.
      seesCustomer,
      customer: customers[0] ?? null,
      seesOrders,
      order: order ?? null,
      chats,
    };
  });

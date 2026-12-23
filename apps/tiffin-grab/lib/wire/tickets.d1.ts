// The support tickets service as the app calls it: PG `ticketsService` method names and argument order, with the db, the signed-in user and
// every effect (staff alerts, the order look-out flag, audit, default owner) bound here. The actor and the clients a staff member sees come
// from the session: the PG `visible` argument is accepted and ignored. A customer reaches only their own tickets; the service enforces it.
import { AuthError, ForbiddenError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { assertCustomerVisible } from "@/lib/tenant/customer-scope.d1";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { enqueueNotification, enqueueStaffNotification } from "@/lib/notifications/enqueue.d1";
import { complaintWhere } from "@/lib/analytics/complaints.service.d1";
import { lookOutForTicket, clearTicketLookOut } from "@/lib/orders/look-out.d1";
import { isStaffRole } from "@/lib/roles";
import { assertReassignAllowed, resolveAssignableOwner } from "@/lib/staff/reassign.d1";
import { defaultOrgIdD1, defaultOwnerD1 } from "@/lib/staff/default-owner.d1";
import * as t from "@/lib/support/tickets.service.d1";
import type { ComplaintFilters } from "@/lib/support/complaint-filters.pure";

export { computeOverdue, OVERDUE_MS, type CreateTicketInput, type QueueRow, type QueueSortColumn, type TicketCategory, type TicketPriority, type TicketRow, type TicketStatus, type TicketMessageAuthor } from "@/lib/support/tickets.service.d1";
type Unused = unknown;
type Notice = Parameters<typeof enqueueNotification>[1];

async function actor(): Promise<t.TicketActor> {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  const staff = isStaffRole(session.user.role) && (await can({ ticket: ["read"] }));
  if (!staff) return { id: session.user.id, isStaff: false };
  const [visible, canWrite] = await Promise.all([resolveSessionVisibleOrgIds(session), can({ ticket: ["write"] })]);
  return { id: session.user.id, isStaff: true, canWrite, visible };
}
const staffVisible = async () => {
  const a = await actor();
  return a.isStaff ? a.visible : [];
};

const fx = (a: t.TicketActor): t.TicketEffects => ({
  defaultOwner: (id) => defaultOwnerD1(db, id, "ticket"),
  defaultOrgId: () => defaultOrgIdD1(db),
  staffAlert: async ({ organizationId, recipientId, ...alert }) => {
    if (recipientId) await enqueueNotification(db, { ...alert, recipientId } as unknown as Notice);
    else await enqueueStaffNotification(db, { ...alert, organizationId } as never);
  },
  lookOut: (orderId, subject) => lookOutForTicket(db, orderId, subject),
  clearLookOut: (orderId) => clearTicketLookOut(db, orderId),
  onEffectError: (err, what) => console.error("ticket effect failed", what, err),
  audit: (e) => recordAuditD1(db, { ...e, createdBy: a.id }),
  // shortcut: no live inbox ping (publishInbox); the bell updates on its next poll. Wire the realtime publish when the staff channel is ported.
});
async function run<R>(f: (a: t.TicketActor, e: t.TicketEffects) => Promise<R>): Promise<R> {
  const a = await actor();
  return f(a, fx(a));
}

export const ticketsService = {
  readAccessible: (id: string) => run((a, e) => t.readAccessibleTicket(db, a, id, e)),
  readForStaff: (id: string) => run((a, e) => t.readTicketForStaff(db, a, id, e)),
  assertReadable: async (id: string) => void (await run((a, e) => t.readAccessibleTicket(db, a, id, e))),
  customerChats: async (raisedBy: string, _visible?: Unused) => t.customerChats(db, raisedBy, await staffVisible()),
  customerOrder: async (ticket: { raisedBy: string; orderId: string | null }, _visible?: Unused) => t.customerOrder(db, ticket, await staffVisible()),
  create: (input: t.CreateTicketInput) => run((a, e) => t.createTicket(db, a, input, e)),
  setOpeningAttachments: (id: string, attachments: Parameters<typeof t.setOpeningAttachments>[3]) => run((a, e) => t.setOpeningAttachments(db, a, id, attachments, e)),
  assertCanReply: (id: string) => run(async (a, e) => ({ ticket: await t.assertCanReply(db, a, id, e), actor: a })),
  reply: (id: string, body: string, attachments: Parameters<typeof t.replyToTicket>[4] = []) => run((a, e) => t.replyToTicket(db, a, id, body, attachments, e)),
  changeStatus: (id: string, to: t.TicketStatus) => run((a, e) => t.changeStatus(db, a, id, to, e)),
  rate: (id: string, stars: number, note?: string | null) => run((a, e) => t.rateTicket(db, a, id, stars, note, e)),
  // The new owner must be active staff of the ticket's own client whom the caller may see: a bare id could name a customer or another client's staff.
  assign: (id: string, ownerId: string) => run(async (a, e) => {
    if (!a.isStaff) throw new ForbiddenError("Staff only");
    const ticket = await t.readTicketForStaff(db, a, id, e);
    const owner = await resolveAssignableOwner(db, ownerId, a.visible, ticket.organizationId);
    return t.assignTicket(db, a, id, owner.id, { ...e, assertReassign: async () => assertReassignAllowed(await can({ member: ["update"] })) });
  }),
  setPriority: (id: string, priority: t.TicketPriority) => run((a, e) => t.setPriority(db, a, id, priority, e)),
  setCategory: (id: string, category: Parameters<typeof t.setCategory>[3], subcategory: string) => run((a, e) => t.setCategory(db, a, id, category, subcategory, e)),
  /** A customer's own tickets, or staff's view of one customer's. */
  listForCustomer: async (userId: string) => {
    const a = await actor();
    if (a.id === userId) return t.listTicketsForCustomer(db, userId);
    if (!a.isStaff) return [];
    await assertCustomerVisible(db, userId, a.visible);
    return t.listTicketsForCustomer(db, userId, a.visible);
  },
  listMessages: (id: string) => run((a, e) => t.listMessages(db, a, id, e)),
  latestStaffReplies: async (userId: string, now = Date.now()) => {
    const session = await getSession();
    if (!session?.user || session.user.id !== userId) return {};
    return t.latestStaffReplies(db, userId, now);
  },
  listQueueOwners: async (_visible?: Unused) => t.listQueueOwners(db, await requireStaffVisible()),
  statusCounts: async (range: { from?: string; to?: string }, _visible?: Unused) => {
    const n = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
    return t.statusCounts(db, { from: n(range.from), to: n(range.to) }, await requireStaffVisible());
  },
  listForQueue: async (sort: Parameters<typeof t.listForQueue>[1], filters: ComplaintFilters | undefined, _visible?: Unused) =>
    t.listForQueue(db, sort, { visible: await requireStaffVisible(), filter: filters ? complaintWhere(filters) : undefined }),
  listQueuePage: async (
    sort: Parameters<typeof t.listQueuePage>[1],
    filters: ComplaintFilters | undefined,
    opts: Omit<Parameters<typeof t.listQueuePage>[2], "visible" | "filter"> & { visible?: Unused },
  ) => {
    const { visible: _v, ...rest } = opts;
    return t.listQueuePage(db, sort, { ...rest, visible: await requireStaffVisible(), filter: filters ? complaintWhere(filters) : undefined });
  },
};

/** The staff queue is for staff with ticket:read; anyone else gets nothing to see. */
async function requireStaffVisible() {
  const a = await actor();
  if (!a.isStaff) throw new AuthError("Staff only");
  return a.visible;
}

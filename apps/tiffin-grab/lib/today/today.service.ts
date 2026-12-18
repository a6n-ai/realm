import { orgScope, type Visible, noVisibleOrgs } from "@/lib/tenant/org-scope";
import { cache } from "@/lib/runtime/request-cache";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { orders, organization, payments } from "@/db/schema";
import { PENDING } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { countMissedDeliveries, listMissedDeliveries } from "@/lib/deliveries/missed-deliveries.service";
import { inquiriesService } from "@/lib/inquiries/inquiries.service";
import { listOrdersPage } from "@/lib/orders/orders.service";
import { countPaymentReviewOrders, paymentReviewWhere } from "@/lib/orders/queries";
import { listRenewals } from "@/lib/renewals/renewals.service";
import { ticketsService } from "@/lib/support/tickets.service";
import { getTodayCounts as todayCounts, getTodayQueue as todayQueue, type TodayDeps } from "./today-core";

export { dayStartMs, PER_KIND_MIXED, rankTodayItems, type TodayCounts } from "./today-core";

const empty = noVisibleOrgs;

/**
 * True when the user sees every client that exists. Day deliveries and the route push are not
 * scoped by client, so only these users get them. A member of the only client counts: "all"
 * alone is reserved for platform admins, which would hide the push card from every client admin.
 */
export async function coversAllOrgs(visible: Visible): Promise<boolean> {
  if (visible === "all") return true;
  if (visible.length === 0) return false;
  const ids = await db.select({ id: organization.id }).from(organization);
  return ids.every((o) => visible.includes(o.id));
}

const reviewPaymentWhere = (visible: Visible) =>
  and(paymentReviewWhere(), planPaymentSql, paymentStatusIn(PENDING), orgScope(orders.organizationId, visible));

export async function countReviewPayments(visible: Visible): Promise<number> {
  if (empty(visible)) return 0;
  const [{ count }] = await db
    .select({ count: sql<number>`cast(count(*) as int)` })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(reviewPaymentWhere(visible));
  return count;
}

/** Payments staff still has to verify, oldest first. An order with two reviewable payments gives two rows. */
export async function listReviewPayments(visible: Visible, limit: number) {
  if (empty(visible)) return [];
  const rows = await db
    .select({
      orderId: orders.publicId,
      deploymentId: orders.deploymentId,
      customer: orders.fullName,
      paymentId: payments.publicId,
      amount: payments.amount,
      method: payments.method,
      reference: payments.reference,
      proof: payments.proof,
      status: payments.status,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(reviewPaymentWhere(visible))
    .orderBy(asc(payments.createdAt), asc(payments.id))
    .limit(limit);
  // Lazy import, as in orders.service: storage signing stays out of callers that need no proof link.
  const { proofView } = await import("../support/ticket-attachments");
  return Promise.all(rows.map(async ({ proof, ...r }) => ({ ...r, proofUrl: (await proofView(proof, [`payments/${r.paymentId}`, `payments/${r.orderId}`]))?.href ?? null })));
}

const OPEN_TICKETS = { categories: [], subcategories: [], statuses: ["open", "in_progress"], priorities: [], plans: [], mealSizes: [], zones: [] };

const deps: TodayDeps = {
  timezone: async () => (await getAppSettings()).timezone,
  countReviewPayments,
  listReviewPayments,
  listMissedDeliveries,
  countMissedDeliveries,
  countPaymentReviewOrders,
  listRenewals,
  listOrdersPage,
  listQueuePage: (visible, size, overdue) =>
    ticketsService.listQueuePage({ column: "lastMessage", dir: overdue ? "asc" : "desc" }, OPEN_TICKETS, { page: { page: 0, size }, overdue, visible }),
  listNewInquiries: (visible, limit) => inquiriesService.listNew(visible, limit),
  countNewInquiries: (visible) => inquiriesService.countNew(visible),
};

/**
 * The open items, most urgent first, at most 50. Each source is read with a limit of 50 before the merge,
 * so the global top 50 is right. A source that throws drops only its kind (returned in `failed`).
 */
export const getTodayQueue = (visible: Visible, now: number, kinds?: Parameters<typeof todayQueue>[3]) => todayQueue(deps, visible, now, kinds);

/** Per-type totals and tile values. */
export const getTodayCounts = cache((visible: Visible, today: string) => todayCounts(deps, visible, today));

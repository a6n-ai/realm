import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { countMissedDeliveries, listMissedDeliveries } from "@/lib/deliveries/missed-deliveries.service.d1";
import { listOrdersPage } from "@/lib/orders/orders-list.d1";
import { countPaymentReviewOrders, paymentReviewWhere } from "@/lib/orders/queries.d1";
import { PENDING } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql.d1";
import { listRenewals } from "@/lib/renewals/renewals.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { proofView } from "@/lib/wire/attachments.d1";
import { inquiriesService } from "@/lib/wire/inquiries.d1";
import { ticketsService } from "@/lib/wire/tickets.d1";
import { getTodayCounts as todayCounts, getTodayQueue as todayQueue, type ReviewPayment, type TodayDeps } from "./today-core";

/** True when the user sees every client that exists (see the Postgres coversAllOrgs). */
export async function coversAllOrgs(db: Db, visible: Visible): Promise<boolean> {
  if (visible === "all") return true;
  if (visible.length === 0) return false;
  const ids = await db.select({ id: s.organization.id }).from(s.organization);
  return ids.every((o) => visible.includes(o.id));
}

const reviewPaymentWhere = (visible: Visible) => and(paymentReviewWhere(), planPaymentSql, paymentStatusIn(PENDING), orgScope(s.orders.organizationId, visible));

export async function countReviewPayments(db: Db, visible: Visible): Promise<number> {
  if (noVisibleOrgs(visible)) return 0;
  const [row] = await db
    .select({ count: sql<number>`cast(count(*) as integer)` })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(reviewPaymentWhere(visible));
  return row?.count ?? 0;
}

/** Payments staff still has to verify, oldest first. An order with two reviewable payments gives two rows. */
export async function listReviewPayments(db: Db, visible: Visible, limit: number): Promise<ReviewPayment[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db
    .select({
      orderId: s.orders.id,
      deploymentId: s.orders.deploymentId,
      customer: s.orders.fullName,
      paymentId: s.payments.id,
      amount: s.payments.amount,
      method: s.payments.method,
      reference: s.payments.reference,
      proof: s.payments.proof,
      status: s.payments.status,
      createdAt: s.payments.createdAt,
    })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(reviewPaymentWhere(visible))
    .orderBy(asc(s.payments.createdAt), asc(s.payments.id))
    .limit(limit);
  // The payments table's CHECKs limit method and status to the same values the Postgres enums hold.
  return Promise.all(rows.map(async ({ proof, ...r }) => ({ ...r, method: r.method as ReviewPayment["method"], status: r.status as ReviewPayment["status"], proofUrl: (await proofView(proof, [`payments/${r.paymentId}`, `payments/${r.orderId}`]))?.href ?? null })));
}

const OPEN_TICKETS = { categories: [], subcategories: [], statuses: ["open", "in_progress"], priorities: [], plans: [], mealSizes: [], zones: [] };

const depsFor = (db: Db): TodayDeps => ({
  timezone: async () => (await getAppSettingsD1(db)).timezone,
  countReviewPayments: (visible) => countReviewPayments(db, visible),
  listReviewPayments: (visible, limit) => listReviewPayments(db, visible, limit),
  listMissedDeliveries: (visible) => listMissedDeliveries(db, visible),
  countMissedDeliveries: (visible) => countMissedDeliveries(db, visible),
  countPaymentReviewOrders: (visible) => countPaymentReviewOrders(db, visible),
  listRenewals: (visible, f, today, page, range, day) => listRenewals(db, visible, f, today, page, range, day),
  listOrdersPage: (condition, page, sort, visible, opts) => listOrdersPage(db, condition, page, sort ?? { column: "created", dir: "desc" }, visible, opts),
  listQueuePage: (visible, size, overdue) =>
    ticketsService.listQueuePage({ column: "lastMessage", dir: overdue ? "asc" : "desc" }, OPEN_TICKETS, { page: { page: 0, size }, overdue, visible }),
  listNewInquiries: (visible, limit) => inquiriesService.listNew(visible, limit),
  countNewInquiries: (visible) => inquiriesService.countNew(visible),
});

export const getTodayQueueD1 = (db: Db, visible: Visible, now: number, kinds?: Parameters<typeof todayQueue>[3]) => todayQueue(depsFor(db), visible, now, kinds);
export const getTodayCountsD1 = (db: Db, visible: Visible, today: string) => todayCounts(depsFor(db), visible, today);

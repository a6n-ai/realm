// The Orders page "Next order" card: which open order staff should act on next, in one ranking.
import type { Condition } from "@foundry/commons/model/condition";
import { DAY_MS } from "@foundry/commons/util/dates";
import { and, eq, lt, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { hasMissedDeliveries, missedWhere } from "@/lib/deliveries/missed-where.d1";
import { OVERDUE_DAYS } from "@/lib/orders/orders-stats.service.d1";
import { ordersListWhere } from "@/lib/orders/queries.d1";
import { ONGOING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { PENDING, type PaymentStatus } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export type NextOrderReason = "verify" | "overdue" | "missed" | "flagged" | "pending";

const REASON_BY_RANK: Record<number, NextOrderReason> = { 0: "verify", 1: "overdue", 2: "missed", 3: "flagged", 4: "pending" };
const NO_REASON = 5;

export type OrderQueueScope = {
  visible: Visible;
  condition?: Condition;
  /** For a viewer without finance:read: no order is ranked by a payment and no payment is read. */
  hidePayments?: boolean;
};

export type NextOrderRow = {
  publicId: string;
  code: string;
  customerName: string;
  phone: string | null;
  planName: string;
  mealSizeName: string;
  /** Cancel is offered only while the order is neither cancelled nor completed. */
  status: string;
  reason: NextOrderReason;
  /** Payment-related reasons only: the payment staff act on, and its amount. */
  paymentPublicId: string | null;
  amount: number | null;
  /** Epoch ms of the signal the order is ranked by (the oldest one first). */
  signalAt: number;
};

type Picked = Omit<NextOrderRow, "reason" | "paymentPublicId" | "amount" | "signalAt"> & {
  id: string;
  rank: number;
  signal: number;
};

/**
 * The one ranking, shared by every query here so the card and its cycle cannot diverge. Each branch
 * names its rank (lower first) and the signal time that breaks ties (oldest first).
 */
function ranking(today: string, hidePayments = false, now = Date.now()) {
  const overdueBefore = now - OVERDUE_DAYS * DAY_MS;
  const payExists = (where: SQL) =>
    sql`exists (select 1 from ${s.payments} where ${s.payments.orderId} = ${s.orders.id} and ${where})`;
  const payMin = (where: SQL) =>
    sql`(select min(${s.payments.createdAt}) from ${s.payments} where ${s.payments.orderId} = ${s.orders.id} and ${where})`;
  const openPayment = (where: SQL): SQL => and(planPaymentSql, where)!;
  const verify = openPayment(eq(s.payments.status, "pending_verification"));
  const overdue = openPayment(and(eq(s.payments.status, "awaiting_payment"), lt(s.payments.createdAt, overdueBefore))!);
  const pending = openPayment(paymentStatusIn(PENDING));
  const missedAt = sql`(select unixepoch(min(${s.deliveries.deliveryDate})) * 1000 from ${s.deliveries} where ${s.deliveries.orderId} = ${s.orders.id} and ${missedWhere(today, "all")})`;
  const branches = [
    { payment: true, when: payExists(verify), rank: 0, signal: payMin(verify) },
    { payment: true, when: payExists(overdue), rank: 1, signal: payMin(overdue) },
    { payment: false, when: hasMissedDeliveries(today), rank: 2, signal: missedAt },
    { payment: false, when: sql`${s.orders.lookOutAt} is not null`, rank: 3, signal: sql`${s.orders.lookOutAt}` },
    { payment: true, when: payExists(pending), rank: 4, signal: payMin(pending) },
  ].filter((b) => !(hidePayments && b.payment));
  const rank = sql`(case ${sql.join(branches.map((b) => sql`when ${b.when} then ${sql.raw(String(b.rank))}`), sql` `)} else ${sql.raw(String(NO_REASON))} end)`;
  const signal = sql`cast(coalesce(case ${sql.join(branches.map((b) => sql`when ${b.when} then ${b.signal}`), sql` `)} end, 0) as real)`;
  // The ranking repeats in select, where and order by; as bound values it passes D1's 100-per-statement limit.
  return { rank: rank.inlineParams(), signal: signal.inlineParams(), order: [rank, signal, s.orders.id] as const };
}

function queueWhere(db: Db, scope: OrderQueueScope, rank: SQL) {
  return and(
    orderStatusIn(ONGOING),
    ordersListWhere(db, scope.condition, scope.visible),
    sql`${rank} < ${NO_REASON}`,
  );
}

async function pick(db: Db, scope: OrderQueueScope, today: string, cursor: SQL | undefined, limit: number, now: number): Promise<NextOrderRow[]> {
  const { rank, signal, order } = ranking(today, scope.hidePayments, now);
  const rows: Picked[] = await db
    .select({
      id: s.orders.id,
      publicId: s.orders.publicId,
      code: s.orders.deploymentId,
      customerName: s.orders.fullName,
      phone: s.users.phone,
      planName: s.plans.name,
      mealSizeName: s.mealSizes.name,
      status: s.orders.status,
      rank: sql<number>`${rank}`,
      signal: sql<number>`${signal}`,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
    .leftJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(and(queueWhere(db, scope, rank), cursor))
    .orderBy(...order)
    .limit(limit);
  return hydrate(db, rows, scope.hidePayments);
}

async function hydrate(db: Db, picked: Picked[], hidePayments?: boolean): Promise<NextOrderRow[]> {
  if (picked.length === 0) return [];
  const ids = picked.map((p) => p.id);
  const open = hidePayments
    ? []
    : await db
        .select({ orderId: s.payments.orderId, publicId: s.payments.publicId, amount: s.payments.amount, status: s.payments.status })
        .from(s.payments)
        // json_each keeps large limits under D1's 100-parameter cap while preserving sort order.
        .where(and(sql`${s.payments.orderId} in (select value from json_each(${JSON.stringify(ids)}))`, planPaymentSql, paymentStatusIn(PENDING)))
        .orderBy(s.payments.createdAt, s.payments.id);
  return picked.map((p) => {
    const reason = REASON_BY_RANK[Number(p.rank)]!;
    const wanted: PaymentStatus | null = reason === "verify" ? "pending_verification" : reason === "overdue" || reason === "pending" ? "awaiting_payment" : null;
    const pay = wanted ? open.find((r) => r.orderId === p.id && r.status === wanted) : undefined;
    return {
      publicId: p.publicId,
      code: p.code,
      customerName: p.customerName,
      phone: p.phone,
      planName: p.planName,
      mealSizeName: p.mealSizeName,
      status: p.status,
      reason,
      paymentPublicId: pay?.publicId ?? null,
      amount: pay ? Number(pay.amount) : null,
      signalAt: Number(p.signal),
    };
  });
}

/** The order the card recommends next. */
export async function nextOrder(db: Db, scope: OrderQueueScope, today: string, now = Date.now()): Promise<NextOrderRow | null> {
  if (noVisibleOrgs(scope.visible)) return null;
  return (await pick(db, scope, today, undefined, 1, now))[0] ?? null;
}

/** The `limit` orders after `afterPublicId` in nextOrder's order, wrapping to the top at the end. Never repeats it. */
export async function upNextOrders(db: Db, scope: OrderQueueScope, today: string, afterPublicId: string, limit: number, now = Date.now()): Promise<NextOrderRow[]> {
  if (noVisibleOrgs(scope.visible) || limit <= 0) return [];
  const { rank, signal } = ranking(today, scope.hidePayments, now);
  const at = sql`(select ${rank}, ${signal}, ${s.orders.id} from ${s.orders} where ${s.orders.publicId} = ${afterPublicId})`;
  const row = sql`(${rank}, ${signal}, ${s.orders.id})`;
  const after = await pick(db, scope, today, sql`${row} > ${at}`, limit, now);
  if (after.length >= limit) return after;
  const before = await pick(db, scope, today, sql`${row} < ${at}`, limit - after.length, now);
  return [...after, ...before];
}

export async function orderQueueCount(db: Db, scope: OrderQueueScope, today: string, now = Date.now()): Promise<number> {
  if (noVisibleOrgs(scope.visible)) return 0;
  const { rank } = ranking(today, scope.hidePayments, now);
  const [row] = await db
    .select({ count: sql<number>`cast(count(*) as integer)` })
    .from(s.orders)
    .where(queueWhere(db, scope, rank));
  return Number(row?.count ?? 0);
}

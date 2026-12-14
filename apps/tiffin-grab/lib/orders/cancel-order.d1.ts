import { and, eq, notInArray } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { Calendar } from "@/lib/deliveries/calendar/calendar";
import type { SyncedStop } from "@/lib/deliveries/calendar/deps";
import { noticeStatementsD1, type StreamFor } from "@/lib/notifications/enqueue.d1";
import { orderBrand, orderTemplateVars } from "@/lib/notifications/events";
import { reverseReferralStmts } from "@/lib/referrals/referrals.d1";
import { reverseCoinAwardStmt, reverseCoinRedemptionStmts, type Stmt } from "@/lib/wallet/wallet.d1";
import { guard } from "@/lib/menu/batch.d1";
import { clearLookOutOnEnd } from "./look-out.d1";
import type { UnpaidDeps } from "./unpaid-checkouts.d1";
import { withOrderLock } from "./order-lock.d1";

/**
 * Terminal: no reverse. Under the order lock, ONE guarded batch takes back the coins the order earned and the referral rewards, gives back
 * the coins held for an order that was never paid (a paid order's spent coins stay spent: money back is a refund), flips the status,
 * cancels the open deliveries, logs it and queues the customer's notice. The look-out clear follows the batch and is idempotent.
 * Returns the synced route stops to remove from OptimoRoute: the caller does that outside, a stop must not outlive a cancelled order.
 */
export async function cancelOrderD1(db: Db, orderId: string, o: { actorId?: string | null; now?: number; streamFor?: StreamFor } = {}): Promise<SyncedStop[]> {
  const now = o.now ?? Date.now();
  const actorId = o.actorId ?? null;
  const stops = await withOrderLock(orderId, async (still) => {
    const [order] = await db.select({
      id: s.orders.id, userId: s.orders.userId, status: s.orders.status, code: s.orders.deploymentId, organizationId: s.orders.organizationId,
      customer: s.users.name, planType: s.plans.planType,
    }).from(s.orders).leftJoin(s.users, eq(s.users.id, s.orders.userId)).leftJoin(s.plans, eq(s.plans.id, s.orders.planId)).where(eq(s.orders.id, orderId)).limit(1);
    if (!order) throw new NotFoundError(`Order not found: ${orderId}`);
    if (order.status === "cancelled") throw new ValidationError("Order is already cancelled");
    // Every tiffin on a completed plan is delivered; cancelling would void delivered rows.
    if (order.status === "completed") throw new ValidationError("This plan is over; there is nothing left to cancel");

    const cal = await Calendar.load(db, orderId, now);
    if (!cal) throw new NotFoundError(`Order not found: ${orderId}`);
    const hit = cal.cancelDeliveries();
    // The reversals ride the same batch as the status flip: a flip that fails takes no coins back from a live order, and a flip that lands
    // cannot lose them. Each is idempotent, and the "never paid" test sits inside the statement, so a payment that settles first keeps its coins.
    // Fails the whole batch when the order ended after it was read: no reversal or notice may land for a cancel whose flip would match nothing.
    cal.also({ toSQL: () => guard("EXISTS (SELECT 1 FROM orders WHERE id = ? AND status NOT IN ('cancelled','completed'))", [orderId]) as { sql: string; params: unknown[] } } as never);
    if (order.userId) {
      const as = (q: Stmt) => ({ toSQL: () => ({ sql: q.sql, params: q.params }) });
      for (const q of [
        reverseCoinAwardStmt({ userId: order.userId, eventType: "order_activated", source: { type: "order", id: order.id } }),
        ...reverseReferralStmts(order.id, now),
        ...reverseCoinRedemptionStmts({ userId: order.userId, orderId: order.id, now, unlessPaid: true }),
      ]) cal.also(as(q) as never);
    }
    cal.also(db.update(s.orders).set({ status: "cancelled", updatedBy: actorId, updatedAt: now }).where(and(eq(s.orders.id, orderId), notInArray(s.orders.status, ["cancelled", "completed"]))));
    cal.also(db.insert(s.orderActivities).values({ orderId, type: "cancelled", fromStatus: order.status, toStatus: "cancelled", createdBy: actorId, organizationId: order.organizationId } as never));
    if (order.userId) {
      for (const stmt of await noticeStatementsD1(db, {
        event: "order_cancelled", recipientId: order.userId, title: "Your order was cancelled", body: `Order ${order.code} has been cancelled.`, href: "/me/deliveries",
        data: { ...orderBrand(order.planType), order: orderTemplateVars(order.code, order.customer) },
        dedupeKey: `order_cancelled:${order.id}`,
      }, { now, streamFor: o.streamFor })) cal.also(stmt as never);
    }
    await cal.commit(still);
    return hit;
  });
  await clearLookOutOnEnd(db, orderId, "order cancelled");
  return stops;
}

/** The unpaid-checkout sweep's cancel seam: staff-style cancel, then the route stops come off OptimoRoute (best effort, as in Postgres). */
export const unpaidDepsD1 = (x: { cancelOpenIntent: UnpaidDeps["cancelOpenIntent"]; removeStops?: (stops: SyncedStop[]) => Promise<void> }): UnpaidDeps => ({
  cancelOrder: async (db, orderId) => {
    const stops = await cancelOrderD1(db, orderId);
    await x.removeStops?.(stops).catch(() => {});
  },
  cancelOpenIntent: x.cancelOpenIntent,
});

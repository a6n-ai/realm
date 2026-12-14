import { sql } from "drizzle-orm";
import { ValidationError, NotFoundError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import { releaseCouponsForOrder } from "@/lib/coupons/coupon-redeem.d1";
import { reverseReferral } from "@/lib/referrals/referrals.d1";
import { reverseCoinAward, reverseCoinRedemption } from "@/lib/wallet/wallet.d1";
import { completeRefund, recordRefundDelta } from "@/lib/payments/stripe-refund.d1";
import type { RefundSideEffects } from "@/lib/payments/d1-seams";

/**
 * Money back means the order's rewards go back: earned coins, spent coins, coupons, the referral. Every step is idempotent on its
 * own, so completeRefund (which runs this under the settle lease before flipping the payment) can be replayed after a crash.
 */
export async function reverseRewards(db: Db, i: { orderId: string; userId: string | null; paymentId: string; addon: boolean }): Promise<void> {
  if (i.addon || !i.userId) return;
  await reverseCoinAward(db, { userId: i.userId, eventType: "order_activated", source: { type: "order", id: i.orderId } });
  // Money back means coins back: a refunded order's spent coins return too.
  await reverseCoinRedemption(db, { userId: i.userId, orderId: i.orderId });
  await releaseCouponsForOrder(db, i.orderId);
  await reverseReferral(db, { id: i.orderId });
}

/**
 * Staff refund of a settled order outside Stripe's webhook (cash, e-transfer): books what the ledger has not yet returned, then
 * completes the refund. Safe to call again after a crash: the ledger booking and the completion are each guarded.
 */
export async function refundOrder(
  db: Db,
  orderId: string,
  fx: Pick<RefundSideEffects, "orderNotice">,
  opts: { actorId?: string | null } = {},
): Promise<void> {
  const [order] = await db.all<{ id: string; user_id: string | null }>(sql`SELECT id, user_id FROM orders WHERE id = ${orderId}`);
  if (!order) throw new NotFoundError(`Order not found: ${orderId}`);
  const [pay] = await db.all<{ id: string; status: string; amount: number; surcharge_amount: number }>(sql`SELECT id, status, amount, surcharge_amount FROM payments WHERE order_id = ${orderId} AND addon_request IS NULL AND status IN ('paid','simulated_paid','refunded') ORDER BY created_at LIMIT 1`);
  if (!pay) throw new ValidationError(`Order ${orderId} has no settled payment to refund`);
  const charged = pay.amount + pay.surcharge_amount;
  if (order.user_id) {
    await recordRefundDelta(db, { paymentId: pay.id, orderId, userId: order.user_id, eventId: `manual-refund:${pay.id}`, piId: "manual", amountRefundedCents: charged });
  }
  await completeRefund(db, { paymentId: pay.id, orderId, userId: order.user_id, note: "Order refunded", refundedCents: charged }, {
    orderNotice: fx.orderNotice,
    reverseRewards,
  });
}

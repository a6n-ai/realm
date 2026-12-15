import { and, eq, sql } from "drizzle-orm";
import { ValidationError, NotFoundError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { releaseCouponsStmts } from "@/lib/coupons/coupon-redeem.d1";
import { reverseReferralStmts } from "@/lib/referrals/referrals.d1";
import { reverseCoinAwardStmt, reverseCoinRedemptionStmts, type Stmt } from "@/lib/wallet/wallet.d1";
import { completeRefund, recordRefundDelta } from "@/lib/payments/stripe-refund.d1";
import type { RefundSideEffects } from "@/lib/payments/d1-seams";

/**
 * Money back means the order's rewards go back: earned coins, spent coins, coupons, the referral. Returned as statements, not run: the
 * refund puts them in ONE atomic batch with the payment's refunded flip, so a reward granted while the refund runs is either reversed by
 * that batch or refused by its own paid check, never kept. Each statement is idempotent, so a replay after a crash is a no-op.
 */
export function reverseRewardsStmts(i: { orderId: string; userId: string | null; addon: boolean }, now = Date.now()): Stmt[] {
  if (i.addon || !i.userId) return [];
  return [
    reverseCoinAwardStmt({ userId: i.userId, eventType: "order_activated", source: { type: "order", id: i.orderId } }),
    ...reverseCoinRedemptionStmts({ userId: i.userId, orderId: i.orderId, now }),
    ...releaseCouponsStmts(i.orderId),
    ...reverseReferralStmts(i.orderId, now),
  ];
}

export const reverseRewards: RefundSideEffects["reverseRewards"] = async (_db, i) => reverseRewardsStmts(i);

/**
 * Staff refund of a settled order outside Stripe's webhook (cash, e-transfer): books what the ledger has not yet returned, then
 * completes the refund. Safe to call again after a crash: the ledger booking and the completion are each guarded.
 */
export async function refundOrder(
  db: Db,
  orderId: string,
  /** Staff's client scope. Required: a refund of another client's order reads as not found. */
  visible: Visible,
  fx: Pick<RefundSideEffects, "orderNotice">,
  opts: { actorId?: string | null } = {},
): Promise<void> {
  const [order] = noVisibleOrgs(visible)
    ? []
    : await db.select({ user_id: s.orders.userId }).from(s.orders).where(and(eq(s.orders.id, orderId), orgScope(s.orders.organizationId, visible))).limit(1);
  if (!order) throw new NotFoundError(`Order not found: ${orderId}`);
  const [pay] = await db.all<{ id: string; status: string; amount: number; surcharge_amount: number; method: string }>(sql`SELECT id, status, amount, surcharge_amount, method FROM payments WHERE order_id = ${orderId} AND addon_request IS NULL AND status IN ('paid','simulated_paid','refunded') ORDER BY created_at LIMIT 1`);
  if (!pay) throw new ValidationError(`Order ${orderId} has no settled payment to refund`);
  // A card payment is refunded in Stripe, whose webhook completes it: booking a manual refund here would claw back rewards while no money returned.
  if (pay.method === "stripe") throw new ValidationError("This order was paid by card: refund it in Stripe");
  const charged = pay.amount + pay.surcharge_amount;
  if (order.user_id) {
    await recordRefundDelta(db, { paymentId: pay.id, orderId, userId: order.user_id, eventId: `manual-refund:${pay.id}`, piId: "manual", amountRefundedCents: charged });
  }
  await completeRefund(db, { paymentId: pay.id, orderId, userId: order.user_id, note: "Order refunded", refundedCents: charged, actorId: opts.actorId ?? null }, {
    orderNotice: fx.orderNotice,
    reverseRewards,
  });
}

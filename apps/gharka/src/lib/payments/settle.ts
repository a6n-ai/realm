import type { StripeNormalized } from "@foundry/payments/stripe";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { createOrderService } from "../orders/service";
import { cardNeedsApproval } from "./card-approval";
import { createPaymentService } from "./service";

/** Starts a pay-first order that staff have just recorded as paid in full. The payment is saved by then, so a failure here only leaves the order for staff to approve. */
export async function startPaid(db: CrmDb, org: string, orderId: string, actor: Actor, now: () => number = Date.now) {
  const [o] = await db.all(sql`SELECT 1 FROM orders WHERE id = ${orderId} AND organization_id = ${org} AND status = 'pending' AND pay_by = 'prepaid' AND payment_status = 'paid'`);
  if (!o) return;
  await createOrderService(db, org, now)
    .start(orderId, actor)
    .catch((err) => console.error("paid order did not start", err));
}

/**
 * Applies one verified Stripe event, then starts a waiting order it paid in full. An order that cannot
 * start keeps waiting for staff. The start also runs for a repeated
 * event, so Stripe's retry finishes one that failed after the payment was written.
 */
export async function settleStripe(db: CrmDb, org: string, e: StripeNormalized, now: () => number = Date.now) {
  const result = await createPaymentService(db, org, now).applyStripe(e);
  if (e.kind !== "paid" || !e.paymentRef || (await cardNeedsApproval(db, org))) return result;
  const [o] = await db.all<{ id: string }>(sql`SELECT o.id FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.id = ${e.paymentRef} AND p.organization_id = ${org} AND p.method = 'stripe' AND p.status = 'paid'
      AND o.status = 'pending' AND o.payment_status = 'paid'`);
  if (o) await createOrderService(db, org, now).start(o.id, null);
  return result;
}

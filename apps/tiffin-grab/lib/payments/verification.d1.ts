import { NotFoundError } from "@foundry/commons";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

import {
  claimPayment,
  getClaimPaymentContext,
  getClaimPaymentContextForOrder,
  rejectPayment,
  updatePaymentReference,
  type PayActor,
} from "./claim.d1";
import { orderPaymentStatuses, paidStatusOf } from "./order-payments.d1";
import { getPaymentConfig } from "./payment-config.d1";
import { refundOrder, reverseRewards, reverseRewardsStmts } from "./reward-reversal.d1";
import { completeRefund, recordRefundDelta } from "./stripe-refund.d1";
import { VERIFY_STEPS, verifyPayment as verifyPaymentCore, type VerifyDeps } from "./verify.d1";

export type { PayActor, VerifyDeps };
export {
  VERIFY_STEPS,
  claimPayment,
  completeRefund,
  getClaimPaymentContext,
  getClaimPaymentContextForOrder,
  getPaymentConfig,
  orderPaymentStatuses,
  paidStatusOf,
  recordRefundDelta,
  refundOrder,
  rejectPayment,
  reverseRewards,
  reverseRewardsStmts,
  updatePaymentReference,
};

export type StaffVerifyOpts = {
  actorId?: string | null;
  providerEventId?: string | null;
  fromProvider?: boolean;
  /** Commits Stripe Tax calculation for verified non-card payments when taxSource === "stripe". */
  commitTax?: (calcId: string, paymentId: string) => Promise<void>;
};

/**
 * Staff-scoped payment approval. Fails closed on empty `visible` or an order outside `visible`,
 * then delegates to `verifyPayment` in `verify.d1` (same guarded capture + resumable settle steps
 * used by the card flow) so a double click or retry can never approve twice.
 */
export async function verifyPayment(
  db: Db,
  visible: Visible,
  paymentId: string,
  deps: VerifyDeps,
  opts: StaffVerifyOpts = {},
): Promise<{ captured: boolean; complete: boolean }> {
  if (noVisibleOrgs(visible)) throw new NotFoundError("Payment not found");
  const [row] = await db
    .select({
      id: s.payments.id,
      orderId: s.payments.orderId,
      method: s.payments.method,
      taxSource: s.payments.taxSource,
      taxCalculationId: s.payments.taxCalculationId,
      organizationId: s.orders.organizationId,
    })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(and(eq(s.payments.id, paymentId), orgScope(s.orders.organizationId, visible)))
    .limit(1);
  if (!row) throw new NotFoundError("Payment not found");

  const actorId = opts.actorId ?? deps.actorId ?? null;
  const res = await verifyPaymentCore(db, paymentId, { ...deps, actorId }, opts);

  if (res.captured && opts.commitTax && row.taxSource === "stripe" && row.method !== "stripe" && row.taxCalculationId) {
    try {
      await opts.commitTax(row.taxCalculationId, paymentId);
    } catch {
      await db.insert(s.orderActivities).values({
        orderId: row.orderId,
        type: "note",
        note: "Stripe Tax commit failed — retry from Payments → Stripe",
        createdBy: actorId,
        organizationId: row.organizationId,
      } as never);
    }
  }

  return res;
}

export type ClaimPaymentContext = {
  paymentPublicId: string;
  orderPublicId: string;
  deploymentId: string;
  amount: string;
  status: (typeof s.payments.$inferSelect)["status"];
  methodId: string;
  methodLabel: string;
  payeeHandle: string | null;
  instructions: string | null;
  requireProof: boolean;
  rejectNote: string | null;
  // Human-friendly memo the customer should include in the transfer.
  referenceHint: string;
};

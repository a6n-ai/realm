import { NotFoundError } from "@foundry/commons";
import type { PaymentConfig } from "@foundry/payments";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PaymentProof } from "@/db/d1/schema/orders";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { claimPayment, type PayActor } from "./claim.d1";
import { UNPAID } from "./status";
import { paymentStatusIn, planPaymentSql } from "./status-sql.d1";
import { verifyPayment, type VerifyDeps } from "./verify.d1";

export async function findUnpaidPayment(db: Db, visible: Visible, orderId: string): Promise<string> {
  const [pay] = noVisibleOrgs(visible) ? [] : await db
    .select({ id: s.payments.id })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(and(eq(s.orders.id, orderId), orgScope(s.orders.organizationId, visible), paymentStatusIn(UNPAID), planPaymentSql))
    .limit(1);
  if (!pay) throw new NotFoundError("No unpaid payment on this order");
  return pay.id;
}

/**
 * Staff already hold the customer's payment screenshot when creating the order: record it as the claim and approve it in
 * one go. The claim is scoped to `actor.visible` and throws first, so the unscoped verify only ever sees a claimed row.
 * Callers MUST check permissions first.
 */
export async function settleWithStaffProof(
  db: Db,
  actor: Extract<PayActor, { kind: "staff" }>,
  paymentId: string,
  input: { proof: PaymentProof; reference?: string | null },
  cfg: PaymentConfig,
  deps: VerifyDeps,
): Promise<{ complete: boolean }> {
  await claimPayment(db, actor, paymentId, { reference: input.reference ?? null, proof: input.proof }, cfg);
  // Approved either way; `complete` false means some follow-on steps are left for the repair sweep, and the caller should say so.
  const { complete } = await verifyPayment(db, paymentId, { ...deps, actorId: actor.userId }, { actorId: actor.userId });
  return { complete };
}

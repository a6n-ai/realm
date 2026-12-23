// D1 sibling of the offline-payment half of verification.ts: a customer (or staff for them) claims a transfer, staff reject a claim or fix
// its reference. Each write is ONE batch: the status flip, the activity row and the customer notice land together or not at all, and a
// guard at the head of the batch re-checks the status the decision was made on, so two racing claims or a claim racing an approval abort.
// Not ported: the staff "New e-Transfer request" feed row (D1 has no in-app feed; Relay shows staff notices) and the inbox/Meta side
// effects, which the action layer fires after this returns.
import { NotFoundError, ValidationError, formatMoney } from "@foundry/commons";
import { findMethod, type PaymentConfig } from "@foundry/payments";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PaymentProof } from "@/db/d1/schema/orders";
import { commit, guard } from "@/lib/menu/batch.d1";
import { noticeStatementsD1, type StreamFor } from "@/lib/notifications/enqueue.d1";
import { paymentMethodLabel } from "@/lib/payments/method-label";
import { SETTLEABLE, UNPAID } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql.d1";
import type { ClaimPaymentContext } from "@/lib/payments/verification.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

/** The signed-in customer (owns the order) or a staff member (sees its organization). Neither id nor scope comes from input. */
export type PayActor = { kind: "customer"; userId: string } | { kind: "staff"; userId: string; visible: Visible };

type Fx = { now?: number; streamFor?: StreamFor };
const notFound = () => new NotFoundError("Payment not found");
const inList = (xs: readonly string[]) => xs.map(() => "?").join(", ");

async function findPayment(db: Db, actor: PayActor, paymentId: string) {
  if (actor.kind === "staff" && noVisibleOrgs(actor.visible)) return undefined;
  const scope = actor.kind === "customer" ? eq(s.orders.userId, actor.userId) : orgScope(s.orders.organizationId, actor.visible);
  const [row] = await db.select({ pay: s.payments, orderId: s.orders.id, deploymentId: s.orders.deploymentId, userId: s.orders.userId, customerName: s.users.name })
    .from(s.payments).innerJoin(s.orders, eq(s.orders.id, s.payments.orderId)).leftJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(and(eq(s.payments.id, paymentId), scope)).limit(1);
  return row;
}

async function loadPayment(db: Db, actor: PayActor, paymentId: string) {
  const row = await findPayment(db, actor, paymentId);
  if (!row) throw notFound();
  return row;
}

/** What the "pay by transfer" screens print. Null for a payment the actor may not see. */
export async function getClaimPaymentContext(db: Db, actor: PayActor, paymentId: string, cfg: PaymentConfig): Promise<ClaimPaymentContext | null> {
  const row = await findPayment(db, actor, paymentId);
  if (!row) return null;
  const { pay, orderId, deploymentId } = row;
  const method = findMethod(cfg, pay.method);
  return {
    paymentPublicId: pay.id,
    orderPublicId: orderId,
    deploymentId,
    amount: pay.amount,
    status: pay.status,
    methodId: pay.method,
    methodLabel: method?.label ?? pay.method,
    payeeHandle: method?.payeeHandle ?? null,
    instructions: method?.instructions ?? null,
    requireProof: method?.requireProof === true,
    rejectNote: pay.status === "rejected" ? (pay.note ?? null) : null,
    referenceHint: deploymentId,
  };
}

export async function getClaimPaymentContextForOrder(db: Db, actor: PayActor, orderId: string, cfg: PaymentConfig): Promise<ClaimPaymentContext | null> {
  const [pay] = await db.select({ id: s.payments.id }).from(s.payments)
    .where(and(eq(s.payments.orderId, orderId), planPaymentSql, paymentStatusIn(SETTLEABLE)))
    .orderBy(desc(s.payments.createdAt)).limit(1);
  return pay ? getClaimPaymentContext(db, actor, pay.id, cfg) : null;
}

/** A transfer reference and/or proof image; the method's requireProof forces the photo. */
export async function claimPayment(db: Db, actor: PayActor, paymentId: string, input: { reference?: string | null; proof?: PaymentProof | null }, cfg: PaymentConfig, fx: Fx = {}): Promise<void> {
  const { pay, orderId, deploymentId, userId, customerName } = await loadPayment(db, actor, paymentId);
  if (pay.method === "stripe") throw new ValidationError("Card payments are settled automatically");
  // Once claimed the payment is in staff hands: no re-submit until they approve or reject it.
  if (!(UNPAID as readonly string[]).includes(pay.status)) throw new ValidationError(`Payment cannot be claimed from status ${pay.status}`);
  const reference = input.reference?.trim() || null;
  const proof = input.proof ?? null;
  if (findMethod(cfg, pay.method)?.requireProof === true && !proof) throw new ValidationError("A payment screenshot is required for this method");
  if (!reference && !proof) throw new ValidationError("Add a payment reference or upload a screenshot");

  const claimedAt = fx.now ?? Date.now();
  const notice = userId ? await noticeStatementsD1(db, {
    event: "payment_received", recipientId: userId, title: "Payment received",
    body: `We received your payment details for ${formatMoney(Number(pay.amount))}. We'll confirm once it's verified.`,
    href: "/me/wallet?tab=bills",
    data: { payment: { amount: formatMoney(Number(pay.amount)), orderCode: deploymentId, customerName: customerName || "there", method: paymentMethodLabel(pay.method, "full") } },
    dedupeKey: `payment_received:${pay.id}:${claimedAt}`,
  }, { now: claimedAt, streamFor: fx.streamFor }) : [];
  await commit(db, [
    guard(`EXISTS (SELECT 1 FROM payments WHERE id = ? AND status IN (${inList(UNPAID)}))`, [pay.id, ...UNPAID]),
    db.update(s.payments).set({ reference, proof, claimedAt, status: "pending_verification", note: null }).where(eq(s.payments.id, pay.id)),
    // Re-claiming after a rejection wipes payments.note, so the rejection reason survives only in this log.
    db.insert(s.orderActivities).values({
      orderId, type: "payment_claimed", createdBy: actor.userId,
      note: [pay.method, reference ? `ref ${reference}` : null, proof ? "proof attached" : null].filter(Boolean).join(" · "),
    } as never),
    ...notice,
  ], () => new ValidationError("This payment was already claimed or settled"));
}

/** Staff only. The claim must still be pending verification when the batch runs, so a concurrent approval is never overwritten. */
export async function rejectPayment(db: Db, actor: Extract<PayActor, { kind: "staff" }>, paymentId: string, note: string): Promise<void> {
  const reason = note.trim();
  if (!reason) throw new ValidationError("Add a reason for rejecting this payment");
  const { pay, orderId } = await loadPayment(db, actor, paymentId);
  if (pay.status !== "pending_verification") throw new ValidationError(`Payment cannot be rejected from status ${pay.status}`);
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM payments WHERE id = ? AND status = 'pending_verification')", [pay.id]),
    db.update(s.payments).set({ status: "rejected", note: reason }).where(eq(s.payments.id, pay.id)),
    db.insert(s.orderActivities).values({ orderId, type: "payment_rejected", note: reason, createdBy: actor.userId } as never),
  ], () => new ValidationError("This payment is no longer waiting for verification"));
}

/** Staff fix a mistyped or missing transfer reference. Logged as an order note: a dedicated activity type would need an enum migration. */
export async function updatePaymentReference(db: Db, actor: Extract<PayActor, { kind: "staff" }>, paymentId: string, reference: string): Promise<void> {
  const next = reference.trim() || null;
  if (next && next.length > 120) throw new ValidationError("Keep the reference under 120 characters");
  const { pay, orderId } = await loadPayment(db, actor, paymentId);
  if (pay.reference === next) return;
  const change = !pay.reference ? `set to ${next}` : next ? `changed from ${pay.reference} to ${next}` : `cleared (was ${pay.reference})`;
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM payments WHERE id = ? AND reference IS ?)", [pay.id, pay.reference]),
    db.update(s.payments).set({ reference: next }).where(eq(s.payments.id, pay.id)),
    db.insert(s.orderActivities).values({ orderId, type: "note", note: `Payment ${pay.id} reference ${change}`, createdBy: actor.userId } as never),
  ], () => new ValidationError("The reference changed meanwhile, reload and try again"));
}

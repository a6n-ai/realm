"use server";

import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { orders, payments, stripeEvents } from "@/db/d1/schema";
import { getSession } from "@/lib/auth/session.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { sendPaymentReminder } from "@/lib/wire/payments-admin.d1";
import { processStripeEvent } from "@/lib/payments/stripe-webhook.d1";
import {
  chargeSavedCardForPayment,
  previewSavedCardCharge,
  reconcileStripe,
  settleStripePayment,
  type ConfirmedCharge,
  type SavedCardPreview,
  type ReconcileRow,
  type SettleOutcome,
} from "@/lib/payments/payment-stripe.d1";
import { refundStripePayment } from "@/lib/payments/stripe-charge.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type Guard } from "@/lib/actions/staff-action.d1";
import { orderAction } from "@/lib/orders/order-action.d1";

const OUTCOME_TEXT: Record<SettleOutcome, string> = {
  paid: "Settled: payment marked paid",
  already_paid: "Already settled",
  not_succeeded: "Stripe has not confirmed this charge yet",
  amount_mismatch: "amount_mismatch: Stripe amount differs from this payment, not settled",
  not_found: "Payment not found",
  unavailable: "Stripe is not connected",
  order_cancelled: "order_cancelled: refund it in Stripe",
};

const REVALIDATE = ["/dashboard/payments/stripe", ["/dashboard/orders/[id]", "page"]] as const;

const FINANCE_READ: Guard = { finance: ["read"] };
const FINANCE_REFUND: Guard = { finance: ["refund"] };
const FINANCE_CHARGE: Guard = { finance: ["charge"] };

async function settle(paymentId: string, source: "staff" | "reconcile") {
  const outcome = await settleStripePayment({ paymentRef: paymentId }, source);
  return { outcome, message: OUTCOME_TEXT[outcome], settled: outcome === "paid" || outcome === "already_paid" };
}

export async function checkStatusAction(paymentId: string) {
  return orderAction({ guard: FINANCE_CHARGE, payment: paymentId, revalidate: REVALIDATE }, async () => {
    return settle(paymentId, "staff");
  });
}

export async function settleFromReconcileAction(paymentRef: string) {
  return orderAction({ guard: FINANCE_CHARGE, payment: paymentRef, revalidate: REVALIDATE }, async () => {
    return settle(paymentRef, "reconcile");
  });
}

export async function refundAction(paymentId: string, amount: string | null, reason: string): Promise<ActionResult> {
  return orderAction({ guard: FINANCE_REFUND, payment: paymentId, revalidate: REVALIDATE }, async () => {
    const session = await getSession();
    await refundStripePayment(paymentId, amount?.trim() ? amount.trim() : null, reason, session!.user.id);
    return "Refund requested in Stripe. The ledger updates when Stripe confirms.";
  });
}

export async function reprocessEventAction(eventId: string): Promise<ActionResult> {
  return staffAction({ guard: FINANCE_CHARGE, revalidate: ["/dashboard/payments/logs"] }, async () => {
    const [ev] = await db.select({ processedAt: stripeEvents.processedAt }).from(stripeEvents).where(eq(stripeEvents.eventId, eventId)).limit(1);
    if (!ev) throw new ValidationError("Event not found");
    if (ev.processedAt) throw new ValidationError("This event was already processed. Use Check status on the payment instead.");
    await processStripeEvent(eventId);
    return "Event reprocessed";
  });
}

export async function reconcileAction(from: number, to: number, cursor?: string): Promise<ActionResult<{ rows: ReconcileRow[]; nextCursor: string | null; truncated: boolean }>> {
  return staffAction({ guard: FINANCE_READ }, async () => {
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) throw new ValidationError("Pick a valid date range");
    return reconcileStripe({ from, to }, cursor);
  });
}

export async function previewSavedCardAction(paymentId: string): Promise<ActionResult<SavedCardPreview>> {
  return orderAction({ guard: FINANCE_CHARGE, payment: paymentId }, () => previewSavedCardCharge(paymentId));
}

export async function chargeSavedCardAction(paymentId: string, confirmed: ConfirmedCharge): Promise<ActionResult<{ linkSent?: boolean; kind: string }>> {
  return orderAction({ guard: FINANCE_CHARGE, payment: paymentId, revalidate: REVALIDATE }, async () => {
    if (typeof confirmed?.paymentMethodId !== "string" || !Number.isInteger(confirmed.amountCents)) {
      throw new ValidationError("Confirm the charge first");
    }
    const r = await chargeSavedCardForPayment(paymentId, (await getSession())!.user.id, confirmed);
    let linkSent = false;
    let message = r.message;
    if (r.kind === "requires_action" || r.kind === "failed" || r.kind === "no_card") {
      const [row] = await db
        .select({ orderPublicId: orders.publicId })
        .from(payments)
        .innerJoin(orders, eq(orders.id, payments.orderId))
        .where(eq(payments.publicId, paymentId))
        .limit(1);
      if (row) {
        try {
          await sendPaymentReminder(row.orderPublicId, paymentId, await currentUserId());
          linkSent = true;
        } catch (e) {
          message = `${message ?? ""} (payment link not sent: ${e instanceof Error ? e.message : "unknown error"})`;
        }
      }
      const base = message ?? (r.kind === "no_card" ? "No saved card" : "Card needs the customer");
      message = linkSent ? `${base}. Payment link emailed to the customer.` : base;
    }
    return { kind: r.kind, linkSent, message: message ?? (r.kind === "succeeded" ? "Charged and settled" : r.kind === "processing" ? "Charge in progress" : "") };
  });
}

import { NotFoundError, ValidationError, formatMoney } from "@foundry/commons";
import { findMethod, type PaymentConfig } from "@foundry/payments";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PaymentReminderVars } from "@/lib/auth/security-events.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { cardPayClosed } from "./card-pay-closed";
import { paymentTemplateVars } from "./email-vars";

type MethodConfig = { payeeHandle?: string | null; instructions?: string | null; requireProof?: boolean };

/** Method-specific `{{payment.instructions}}` / `{{payment.action}}`, so one template reads right for every method. */
export function reminderInstructions(
  pay: { method: string; amount: string },
  orderRef: string,
  method: MethodConfig | null,
): { instructions: string; action: string } {
  const amount = formatMoney(Number(pay.amount));
  if (pay.method === "stripe") {
    return { instructions: `Pay ${amount} for order ${orderRef} securely by card.`, action: "Pay by card" };
  }
  if (pay.method === "etransfer") {
    const to = method?.payeeHandle ? ` to ${method.payeeHandle}` : "";
    return {
      instructions: `Send an Interac e-Transfer of ${amount}${to} with ${orderRef} in the message, then upload a screenshot of the transfer.`,
      action: "Upload payment screenshot",
    };
  }
  const custom = method?.instructions?.trim();
  return {
    instructions: custom || `Please complete your payment of ${amount} for order ${orderRef}.`,
    action: method?.requireProof ? "Upload payment proof" : "View my bill",
  };
}

export type ReminderDeps = {
  cfg: PaymentConfig;
  /** The sign-in link mail (Better Auth), injected: auth is not on D1 here. */
  sendLink(email: string, vars: PaymentReminderVars, callbackURL?: string): Promise<unknown>;
};

/** Staff-triggered only, never scheduled. Callers MUST authorize (requirePermission) first. */
export async function sendPaymentReminder(
  db: Db,
  actor: { userId: string; visible: Visible },
  orderId: string,
  paymentId: string,
  deps: ReminderDeps,
): Promise<void> {
  const [row] = noVisibleOrgs(actor.visible) ? [] : await db
    .select({ pay: s.payments, orderStatus: s.orders.status, orderRef: s.orders.deploymentId, email: s.users.email, name: s.users.name })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .innerJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(and(eq(s.payments.id, paymentId), eq(s.orders.id, orderId), orgScope(s.orders.organizationId, actor.visible)))
    .limit(1);
  if (!row) throw new NotFoundError("Payment not found");
  if (row.pay.status !== "awaiting_payment" && row.pay.status !== "rejected") {
    throw new ValidationError("Only an unpaid or rejected payment can be reminded");
  }
  if (row.pay.addonRequest && (row.pay.expiresAt == null || row.pay.expiresAt <= Date.now())) {
    throw new ValidationError("This add-on link is expired or cancelled. Regenerate it first.");
  }
  if (row.pay.method === "stripe" && cardPayClosed(row.orderStatus, row.pay.expiresAt)) {
    throw new ValidationError("This card payment can no longer be paid, so there is nothing to remind.");
  }
  if (!row.email) throw new ValidationError("Customer has no email address");

  const method = findMethod(deps.cfg, row.pay.method) as MethodConfig | undefined;
  await deps.sendLink(row.email, {
    ...paymentTemplateVars(row.pay, row.orderRef, row.name),
    ...reminderInstructions(row.pay, row.orderRef, method ?? null),
  }, row.pay.method === "stripe" ? `/me/pay/${row.pay.id}` : undefined);

  await db.insert(s.orderActivities).values({
    orderId,
    type: "note",
    note: `Payment reminder emailed to ${row.email}`,
    createdBy: actor.userId,
  } as never);
}

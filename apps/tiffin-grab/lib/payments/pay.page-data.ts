import { findOwnedPayment } from "@/lib/account/customer";
import { payPageLines } from "@/lib/billing/pay-lines";
import { toCents } from "@/lib/money";
import { cardCheckoutContext } from "@/lib/payments/card-checkout-context";
import { cardPayClosed } from "@/lib/payments/card-pay-closed";
import { resolveProvince } from "@/lib/tax/canada";

/** The card payment page of the session user's own payment; null for anyone else's, as for an unknown id. */
export async function payPageData(sessionUserId: string, paymentId: string, isReturn: boolean) {
  const row = await findOwnedPayment(paymentId, sessionUserId);
  if (!row) return null;
  const ctx = await cardCheckoutContext(sessionUserId, resolveProvince({ postalCode: row.order.postalCode }), row.order);
  const pl = payPageLines(row.pay, row.order);
  return {
    paymentId,
    deploymentId: row.order.deploymentId,
    planTitle: row.meal,
    planSubtitle: row.plan,
    status: row.pay.status,
    method: row.pay.method,
    ctx,
    amountCents: toCents(row.pay.amount),
    lines: [...pl.lines, ...pl.taxLines],
    total: pl.total,
    isReturn,
    closed: cardPayClosed(row.order.status, row.pay.expiresAt),
  };
}

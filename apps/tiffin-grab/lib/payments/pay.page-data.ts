import { findOwnedPayment } from "@/lib/account/customer";
import { cardCheckoutContext } from "@/lib/payments/card-checkout-context";
import { resolveProvince } from "@/lib/tax/canada";
import { shapePay } from "./pay.shape";

/** The card payment page of the session user's own payment; null for anyone else's, as for an unknown id. */
export async function payPageData(sessionUserId: string, paymentId: string, isReturn: boolean) {
  const row = await findOwnedPayment(paymentId, sessionUserId);
  if (!row) return null;
  const ctx = await cardCheckoutContext(sessionUserId, resolveProvince({ postalCode: row.order.postalCode }), row.order);
  return shapePay(paymentId, row, ctx, isReturn);
}

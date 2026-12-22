import { enabledMethods } from "@foundry/payments";
import type { Db } from "@/db/d1/client";
import { getPaymentConfig } from "@/lib/payments/payment-config.d1";
import { stripeMethodAvailable } from "@/lib/payments/stripe.d1";


// Card is offered only while Stripe is actually usable, so a half-configured account never strands a customer.
export async function checkoutPaymentMethods(db: Db): Promise<CheckoutPaymentMethod[]> {
  const card = await stripeMethodAvailable();
  return enabledMethods(await getPaymentConfig(db))
    .filter((m) => m.id === "cash" || m.id === "etransfer" || (m.id === "stripe" && card))
    .map((m) => ({ id: m.id, label: m.label, instructions: m.instructions, payeeHandle: m.payeeHandle, requireProof: m.requireProof }));
}

export interface CheckoutPaymentMethod {
  id: string;
  label: string;
  instructions?: string;
  payeeHandle?: string;
  requireProof?: boolean;
}

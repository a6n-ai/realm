import { providerFor } from "@foundry/payments";
import { CODE_ERROR_MESSAGE, type CodeError } from "@/lib/discounts/quote";
import { paymentsService } from "@/lib/services/payments.service";
import { notFound } from "@/lib/web/navigation";

/** The family's own payment, or notFound(): readForFamily refuses another family's id. */
export async function payPageData(id: string, userPublicId: string, codeError: string | undefined) {
  const payment = await paymentsService.readForFamily(id, userPublicId).catch(() => null);
  if (!payment) notFound();
  const initiated = providerFor(payment.methodConfig).initiate({
    orderRef: payment.bookingPublicId,
    amount: Number(payment.amount),
    method: payment.methodConfig,
  });
  const pricing = payment.pricing;
  return {
    publicId: payment.publicId,
    bookingPublicId: payment.bookingPublicId,
    methodLabel: payment.methodConfig.label,
    currency: payment.currency,
    amount: payment.amount,
    status: payment.status,
    codeMessage: codeError && codeError in CODE_ERROR_MESSAGE ? CODE_ERROR_MESSAGE[codeError as CodeError] : null,
    pricing:
      pricing && pricing.adjustments.length
        ? {
            subtotal: pricing.subtotal,
            taxTotal: pricing.taxTotal,
            adjustments: pricing.adjustments.map((a) => ({
              key: a.kind + a.publicId,
              label: a.kind === "wallet" ? `Wallet coins (${a.coins})` : a.code ? `Code ${a.code}` : a.name,
              amount: a.amount,
            })),
          }
        : null,
    instructions:
      initiated.kind === "manual_instructions"
        ? { payeeHandle: initiated.payeeHandle ?? null, text: initiated.instructions ?? null, reference: initiated.reference }
        : null,
  };
}

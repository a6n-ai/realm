import { payPageLines } from "@/lib/billing/pay-lines";
import { toCents } from "@/lib/money";
import type { CardCheckoutContext } from "@/lib/payments/card-checkout-context.d1";
import { cardPayClosed } from "@/lib/payments/card-pay-closed";

type PayRow = {
  pay: Parameters<typeof payPageLines>[0] & { status: string; method: string; expiresAt: number | null };
  order: Parameters<typeof payPageLines>[1] & { deploymentId: string; status: string };
  meal: string;
  plan: string;
};

/** `row.pay.amount` is a decimal string in dollars; `expiresAt` is epoch ms. */
export function shapePay(paymentId: string, row: PayRow, ctx: CardCheckoutContext, isReturn: boolean) {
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

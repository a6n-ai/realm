import { Badge } from "@foundry/ui/admin/badge";

const METHOD = { stripe: "Stripe", wallet: "Wallet", cash: "Cash", bank_transfer: "Bank transfer", card_terminal: "Card terminal" } as const;
export const methodLabel = (m: string) => METHOD[m as keyof typeof METHOD] ?? m;

/** One payment's state; a partly refunded payment still reads as paid, with the refund beside it. */
export function PaymentBadge({ status, refundedAed, amountAed, link }: { status: string; refundedAed: number; amountAed: number; link: boolean }) {
  if (status === "paid" && refundedAed >= amountAed) return <Badge variant="outline">Refunded</Badge>;
  if (status === "paid") return <Badge variant="secondary">Paid</Badge>;
  if (status === "pending") return <Badge variant="outline">{link ? "Link sent" : "Paying now"}</Badge>;
  if (status === "expired") return <Badge variant="outline">{link ? "Link expired" : "Card not paid"}</Badge>;
  return <Badge variant="outline">Cancelled</Badge>;
}

export const dateTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });

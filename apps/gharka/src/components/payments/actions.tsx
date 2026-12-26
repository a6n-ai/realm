import { ValidationError } from "@foundry/commons";
import { Button } from "@foundry/ui/admin/button";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import type { RowAction } from "@foundry/ui/admin/row-menu";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { CheckIcon, CopyIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { cancelPaymentFn } from "../../lib/payments/payments.fns";
import type { PaymentRow } from "../../lib/payments/service";
import { formatAed } from "../../lib/plan-builder";
import { RefundDialog } from "./dialogs";

type Refusal = { ok: false; code: string; message?: string };
export const failText = (r: Refusal) => r.message ?? errorText(new Error(r.code));

export async function copyLink(url: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Payment link copied", { description: "Send it to the customer on WhatsApp or email." });
    return true;
  } catch {
    toast.error("Could not copy. Use Copy link on the payment.");
    return false;
  }
}

const leftOf = (p: PaymentRow) => Math.round((p.amountAed - p.refundedAed) * 100) / 100;
const openLink = (p: PaymentRow) => (p.status === "pending" ? p.checkoutUrl : null);

function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button size="sm" variant="outline" onClick={() => void copyLink(url).then(setCopied)} prefix={copied ? <CheckIcon /> : <CopyIcon />}>
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

/** What staff may do to one payment, the same on the list, the payment page and the order page. Render `dialogs` once. */
export function usePaymentActions({ canCreate, canRefund }: { canCreate: boolean; canRefund: boolean }): {
  menu: (p: PaymentRow) => RowAction[];
  buttons: (p: PaymentRow) => ReactNode;
  dialogs: ReactNode;
} {
  const router = useRouter();
  const [cancelling, setCancelling] = useState<PaymentRow | null>(null);
  const [refunding, setRefunding] = useState<PaymentRow | null>(null);
  const mayCancel = (p: PaymentRow) => canCreate && openLink(p) !== null;
  const mayRefund = (p: PaymentRow) => canRefund && p.status === "paid" && leftOf(p) > 0;

  return {
    menu: (p) => [
      { label: "Copy link", onSelect: () => void copyLink(openLink(p)!), hidden: !mayCancel(p) },
      { label: "Open order", to: `/app/staff/orders/${p.orderId}` },
      { label: "Open customer", to: `/app/staff/customers/${p.customerId}` },
      { label: "Refund", onSelect: () => setRefunding(p), hidden: !mayRefund(p) },
      { label: "Cancel link", onSelect: () => setCancelling(p), destructive: true, hidden: !mayCancel(p) },
    ],
    buttons: (p) =>
      mayCancel(p) || mayRefund(p) ? (
        <span className="flex flex-wrap gap-2">
          {mayCancel(p) ? (
            <>
              <CopyLinkButton url={openLink(p)!} />
              <Button size="sm" variant="outline" onClick={() => setCancelling(p)}>
                Cancel link
              </Button>
            </>
          ) : null}
          {mayRefund(p) ? (
            <Button size="sm" variant="outline" onClick={() => setRefunding(p)}>
              Refund
            </Button>
          ) : null}
        </span>
      ) : null,
    dialogs: (
      <>
        <ConfirmDialog
          open={cancelling !== null}
          onOpenChange={(o) => !o && setCancelling(null)}
          title="Cancel this payment link?"
          description={cancelling ? `${cancelling.customerName} can no longer pay ${formatAed(cancelling.amountAed)} with it. You can send a new link later.` : undefined}
          confirmLabel="Cancel link"
          dismissLabel="Keep link"
          onConfirm={async () => {
            const res = await cancelPaymentFn({ data: { id: cancelling!.id } });
            // Thrown so the dialog stays open and shows why.
            if (!res.ok) throw new ValidationError(failText(res));
            toast.success("Payment link cancelled");
            await router.invalidate();
          }}
        />
        {refunding ? <RefundDialog paymentId={refunding.id} method={refunding.method} leftAed={leftOf(refunding)} onClose={() => setRefunding(null)} /> : null}
      </>
    ),
  };
}

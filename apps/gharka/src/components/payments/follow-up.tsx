import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../lib/error-copy";
import { checkPaymentFn, remindPaymentFn } from "../../lib/payments/payments.fns";
import type { PaymentRow } from "../../lib/payments/service";
import { formatAed } from "../../lib/plan-builder";

function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function RemindButton({ orderId }: { orderId: string }) {
  const { busy, run } = useBusy();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={() =>
        void run(async () => {
          const res = await remindPaymentFn({ data: { orderId } });
          if (!res.ok) return void toast.error(errorText(new Error(res.code)));
          toast.success("Reminder sent");
        })
      }
    >
      Send reminder
    </Button>
  );
}

/** What staff do with a card link the customer has not paid: open it, message it, or ask Stripe whether it was paid. */
export function LinkFollowUp({ payment, canCreate }: { payment: PaymentRow; canCreate: boolean }) {
  const router = useRouter();
  const { busy, run } = useBusy();
  if (payment.method !== "stripe" || payment.status === "paid" || payment.status === "cancelled" || !payment.checkoutUrl) return null;
  const url = payment.checkoutUrl;
  const message = `Hi ${payment.customerName}, here is your payment link for ${formatAed(payment.amountAed)}: ${url}`;
  return (
    <div className="flex flex-wrap gap-2">
      {payment.status === "pending" ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => window.open(url, "_blank", "noopener")}>
            Open link
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void run(async () => void (await navigator.clipboard.writeText(message), toast.success("Message copied")))}>
            Copy WhatsApp message
          </Button>
        </>
      ) : null}
      {canCreate ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const res = await checkPaymentFn({ data: { id: payment.id } });
              if (!res.ok) return void toast.error("message" in res ? res.message : errorText(new Error(res.code)));
              if (res.paid) toast.success("Paid");
              else toast.success("Not paid yet");
              await router.invalidate();
            })
          }
        >
          Check status
        </Button>
      ) : null}
    </div>
  );
}

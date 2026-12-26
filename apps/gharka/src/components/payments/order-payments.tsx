import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { CopyIcon } from "lucide-react";
import { useState } from "react";
import { errorText } from "../../lib/error-copy";
import { cancelPaymentFn, stripeLinkFn } from "../../lib/payments/payments.fns";
import type { OrderMoney, PaymentRow } from "../../lib/payments/service";
import { formatAed } from "../../lib/plan-builder";
import { PayFromWalletDialog, RecordPaymentDialog, RefundDialog } from "./dialogs";
import { dateTime, methodLabel, PaymentBadge } from "./format";

type Refusal = { ok: false; code: string; message?: string };
const failText = (r: Refusal) => r.message ?? errorText(new Error(r.code));

async function copy(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Payment link copied", { description: "Send it to the customer on WhatsApp or email." });
  } catch {
    toast.error("Could not copy. Use Copy link on the payment row.");
  }
}

/** The order page's Payment card: what is owed, each payment, and the actions staff may take. */
export function OrderPayments({ orderId, live, money, stripe, canCreate, canRefund }: { orderId: string; live: boolean; money: OrderMoney; stripe: boolean; canCreate: boolean; canRefund: boolean }) {
  const router = useRouter();
  const [recording, setRecording] = useState(false);
  const [walletPaying, setWalletPaying] = useState(false);
  const [refunding, setRefunding] = useState<PaymentRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const owed = money.outstandingAed > 0;

  async function link() {
    setBusy("link");
    try {
      const res = await stripeLinkFn({ data: { orderId } });
      if (!res.ok) return void toast.error(failText(res));
      await router.invalidate();
      if (res.url) await copy(res.url);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function cancel(id: string) {
    setBusy(id);
    try {
      const res = await cancelPaymentFn({ data: { id } });
      if (!res.ok) return void toast.error(failText(res));
      toast.success("Payment link cancelled");
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <dl className="grid grid-cols-3 gap-2 text-sm">
        {[
          ["Total", money.totalAed],
          ["Paid", money.paidAed],
          ["Owed", money.outstandingAed],
        ].map(([label, n]) => (
          <div key={label} className="grid gap-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-mono tabular-nums">{formatAed(n as number)}</dd>
          </div>
        ))}
      </dl>
      {canCreate && owed ? (
        <div className="flex flex-wrap gap-2">
          {stripe && live ? (
            <Button size="sm" disabled={busy === "link"} onClick={() => void link()}>
              Stripe payment link
            </Button>
          ) : null}
          {money.walletAed > 0 && live ? (
            <Button size="sm" variant="outline" onClick={() => setWalletPaying(true)}>
              {`Pay from wallet (${formatAed(money.walletAed)})`}
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => setRecording(true)}>
            Record payment
          </Button>
        </div>
      ) : null}
      {canCreate && owed && !stripe ? <p className="text-xs text-muted-foreground">Connect Stripe in Settings → Integrations to send card payment links.</p> : null}
      {money.payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments yet.</p>
      ) : (
        <ul className="grid divide-y">
          {money.payments.map((p) => {
            const left = Math.round((p.amountAed - p.refundedAed) * 100) / 100;
            return (
              <li key={p.id} className="grid gap-1 py-2 text-sm">
                <span className="flex items-center justify-between gap-2">
                  <span>
                    {methodLabel(p.method)} · <span className="font-mono tabular-nums">{formatAed(p.amountAed)}</span>
                  </span>
                  <PaymentBadge status={p.status} refundedAed={p.refundedAed} amountAed={p.amountAed} link={p.checkoutUrl !== null} />
                </span>
                <span className="text-xs text-muted-foreground">
                  {dateTime.format(p.paidAt ?? p.createdAt)}
                  {p.reference ? ` · ${p.reference}` : ""}
                  {p.refundedAed > 0 ? ` · ${formatAed(p.refundedAed)} refunded` : ""}
                </span>
                {p.status === "pending" && p.checkoutUrl && canCreate ? (
                  <span className="flex gap-1">
                    {p.checkoutUrl ? (
                      <Button size="sm" variant="ghost" className="px-1" onClick={() => void copy(p.checkoutUrl!)} prefix={<CopyIcon />}>
                        Copy link
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" className="px-1" disabled={busy === p.id} onClick={() => void cancel(p.id)}>
                      Cancel link
                    </Button>
                  </span>
                ) : null}
                {p.status === "paid" && left > 0 && canRefund ? (
                  <span>
                    <Button size="sm" variant="ghost" className="px-1" onClick={() => setRefunding(p)}>
                      Refund
                    </Button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {recording ? <RecordPaymentDialog orderId={orderId} outstandingAed={money.outstandingAed} onClose={() => setRecording(false)} /> : null}
      {walletPaying ? <PayFromWalletDialog orderId={orderId} outstandingAed={money.outstandingAed} walletAed={money.walletAed} onClose={() => setWalletPaying(false)} /> : null}
      {refunding ? (
        <RefundDialog paymentId={refunding.id} method={refunding.method} leftAed={Math.round((refunding.amountAed - refunding.refundedAed) * 100) / 100} onClose={() => setRefunding(null)} />
      ) : null}
    </>
  );
}

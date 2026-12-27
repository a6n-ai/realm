import { Button } from "@foundry/ui/admin/button";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../lib/error-copy";
import { stripeLinkFn } from "../../lib/payments/payments.fns";
import type { OrderMoney } from "../../lib/payments/service";
import { formatAed } from "../../lib/plan-builder";
import { copyLink, failText, usePaymentActions } from "./actions";
import { PayFromWalletDialog, RecordPaymentDialog } from "./dialogs";
import { LinkFollowUp, RemindButton } from "./follow-up";
import { dateTime, methodLabel, PaymentBadge } from "./format";
import { EditReference } from "./reference";

/** The order page's Payment card: what is owed, each payment, and the actions staff may take. */
export function OrderPayments({ orderId, live, money, stripe, canCreate, canRefund }: { orderId: string; live: boolean; money: OrderMoney; stripe: boolean; canCreate: boolean; canRefund: boolean }) {
  const router = useRouter();
  const [recording, setRecording] = useState(false);
  const [walletPaying, setWalletPaying] = useState(false);
  const [linking, setLinking] = useState(false);
  const actions = usePaymentActions({ canCreate, canRefund });
  const owed = money.outstandingAed > 0;

  async function link() {
    setLinking(true);
    try {
      const res = await stripeLinkFn({ data: { orderId } });
      if (!res.ok) return void toast.error(failText(res));
      await router.invalidate();
      if (res.url) await copyLink(res.url);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setLinking(false);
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
      {money.payments.some((p) => p.refundedAed > 0) ? <p className="text-sm text-muted-foreground">{`${formatAed(money.payments.reduce((n, p) => n + p.refundedAed, 0))} refunded`}</p> : null}
      {canCreate && owed ? (
        <div className="flex flex-wrap gap-2">
          {live ? <RemindButton orderId={orderId} /> : null}
          {stripe && live ? (
            <Button size="sm" loading={linking} onClick={() => void link()}>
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
      {canCreate && owed && !stripe ? <p className="text-xs text-muted-foreground">Connect Stripe in Settings → Plugin marketplace to send card payment links.</p> : null}
      {money.payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments yet.</p>
      ) : (
        <ul className="grid divide-y">
          {money.payments.map((p) => {
            return (
              <li key={p.id} className="grid gap-2 py-3 text-sm">
                <span className="flex items-center justify-between gap-2">
                  <ConsoleLink to={`/app/staff/payments/${p.id}`} className="underline-offset-4 hover:underline focus-visible:underline">
                    {methodLabel(p.method)} · <span className="font-mono tabular-nums">{formatAed(p.amountAed)}</span>
                  </ConsoleLink>
                  <PaymentBadge status={p.status} refundedAed={p.refundedAed} amountAed={p.amountAed} link={p.checkoutUrl !== null} />
                </span>
                <span className="text-xs text-muted-foreground">
                  {dateTime.format(p.paidAt ?? p.createdAt)}
                  {p.reference ? ` · ${p.reference}` : ""}
                  {p.refundedAed > 0 ? ` · ${formatAed(p.refundedAed)} refunded` : ""}
                </span>
                {p.note ? <span className="text-xs">{p.note}</span> : null}
                {canCreate && p.method !== "stripe" ? <EditReference paymentId={p.id} reference={p.reference} /> : null}
                <LinkFollowUp payment={p} canCreate={canCreate} />
                {actions.buttons(p)}
              </li>
            );
          })}
        </ul>
      )}
      {recording ? <RecordPaymentDialog orderId={orderId} outstandingAed={money.outstandingAed} onClose={() => setRecording(false)} /> : null}
      {walletPaying ? <PayFromWalletDialog orderId={orderId} outstandingAed={money.outstandingAed} walletAed={money.walletAed} onClose={() => setWalletPaying(false)} /> : null}
      {actions.dialogs}
    </>
  );
}

import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { useState } from "react";
import { recordPaymentFn, refundPaymentFn } from "../../lib/payments/payments.fns";
import { MANUAL_METHODS } from "../../lib/payments/schemas";
import { formatAed } from "../../lib/plan-builder";
import { payFromWalletFn } from "../../lib/wallet/wallet.fns";
import { Choice, Field } from "../customers/forms";
import { Actions, useSubmit } from "../page/form-dialog";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { methodLabel } from "./format";

export function RecordPaymentDialog({ orderId, outstandingAed, onClose }: { orderId: string; outstandingAed: number; onClose: () => void }) {
  const [method, setMethod] = useState<(typeof MANUAL_METHODS)[number]>("cash");
  const [amount, setAmount] = useState(String(outstandingAed));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const { submit, error, pending } = useSubmit(
    () => recordPaymentFn({ data: { orderId, method, amountAed: Number(amount), reference, note } }),
    "Payment recorded",
    onClose,
  );
  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="Record payment" description={`Money already received. ${formatAed(outstandingAed)} is still owed.`}>
      <form onSubmit={submit} className="grid gap-4">
        <Field id="pay-method" label="Method">
          <Choice id="pay-method" value={method} onChange={setMethod} placeholder="Method" options={MANUAL_METHODS.map((m) => ({ value: m, label: methodLabel(m) }))} />
        </Field>
        <Field id="pay-amount" label="Amount (AED)">
          <Input id="pay-amount" type="number" inputMode="decimal" step="0.01" min="0.01" max={outstandingAed} required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="pay-ref" label="Reference">
          <Input id="pay-ref" maxLength={128} placeholder="Transfer or receipt number" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field id="pay-note" label="Note">
          <Textarea id="pay-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <FormError error={error} />
        <Actions onClose={onClose} pending={pending} label="Record payment" />
      </form>
    </ResponsiveDialog>
  );
}

export function RefundDialog({ paymentId, method, leftAed, onClose }: { paymentId: string; method: string; leftAed: number; onClose: () => void }) {
  const [amount, setAmount] = useState(String(leftAed));
  const [note, setNote] = useState("");
  const { submit, error, pending } = useSubmit(() => refundPaymentFn({ data: { id: paymentId, amountAed: Number(amount), note } }), "Refund recorded", onClose);
  return (
    <ResponsiveDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Refund payment"
      description={method === "stripe" ? "Stripe returns the money to the customer's card." : method === "wallet" ? "The money goes back into the customer's wallet." : `Record money you have already given back (${methodLabel(method).toLowerCase()}).`}
    >
      <form onSubmit={submit} className="grid gap-4">
        <Field id="ref-amount" label={`Amount, up to ${formatAed(leftAed)}`}>
          <Input id="ref-amount" type="number" inputMode="decimal" step="0.01" min="0.01" max={leftAed} required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="ref-note" label="Reason">
          <Textarea id="ref-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <FormError error={error} />
        <Actions onClose={onClose} pending={pending} label="Refund" />
      </form>
    </ResponsiveDialog>
  );
}

export function PayFromWalletDialog({ orderId, outstandingAed, walletAed, onClose }: { orderId: string; outstandingAed: number; walletAed: number; onClose: () => void }) {
  const most = Math.min(outstandingAed, walletAed);
  const [amount, setAmount] = useState(String(most));
  const { submit, error, pending } = useSubmit(() => payFromWalletFn({ data: { orderId, amountAed: Number(amount) } }), "Paid from wallet", onClose);
  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="Pay from wallet" description={`${formatAed(walletAed)} in the wallet; ${formatAed(outstandingAed)} owed.`}>
      <form onSubmit={submit} className="grid gap-4">
        <Field id="walpay-amount" label="Amount (AED)">
          <Input id="walpay-amount" type="number" inputMode="decimal" step="0.01" min="0.01" max={most} required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <FormError error={error} />
        <Actions onClose={onClose} pending={pending} label="Pay from wallet" />
      </form>
    </ResponsiveDialog>
  );
}

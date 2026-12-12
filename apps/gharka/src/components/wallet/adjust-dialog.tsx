import { FormError } from "@foundry/ui/admin/form-error";
import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { formatAed } from "../../lib/plan-builder";
import { adjustWalletFn } from "../../lib/wallet/wallet.fns";
import { Choice, Field } from "../customers/forms";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";

const DIRECTIONS = [
  { value: "credit", label: "Add credit" },
  { value: "debit", label: "Take credit off" },
] as const;

export function AdjustWalletDialog({ customerId, customerName, balanceAed, onClose }: { customerId: string; customerName: string; balanceAed: number; onClose: () => void }) {
  const router = useRouter();
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await adjustWalletFn({ data: { customerId, direction, amountAed: Number(amount), note } });
      if (!res.ok) return setError(errorText(new Error(res.code)));
      toast.success(direction === "credit" ? "Credit added" : "Credit taken off", { description: `${customerName} · ${formatAed(Number(amount))}` });
      await router.invalidate();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={`${customerName}'s wallet`} description={`Balance ${formatAed(balanceAed)}. Credit can pay for orders.`}>
      <form onSubmit={submit} className="grid gap-4">
        <Field id="wal-dir" label="Change">
          <Choice id="wal-dir" value={direction} onChange={setDirection} placeholder="Change" options={DIRECTIONS} />
        </Field>
        <Field id="wal-amount" label="Amount (AED)">
          <Input id="wal-amount" type="number" inputMode="decimal" step="0.01" min="0.01" max={direction === "debit" ? balanceAed : undefined} required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="wal-note" label="Reason">
          <Textarea id="wal-note" required maxLength={500} placeholder="e.g. Late delivery on 9 Dec" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Save
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}

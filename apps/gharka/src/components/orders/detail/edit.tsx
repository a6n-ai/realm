import { Button } from "@foundry/ui/admin/button";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../../lib/error-copy";
import { setAddressFn, setNotesFn, setOwnerFn } from "../../../lib/orders/orders.fns";
import { AddressDialog, Choice } from "../../customers/forms";
import type { OrderData } from "./parts";

const NO_OWNER = "none";

/** One save at a time; says what happened and reads the order again. */
export function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function save(call: () => Promise<{ ok: true } | { ok: false; code: string }>, done: string) {
    setBusy(true);
    try {
      const res = await call();
      if (res.ok) toast.success(done);
      else toast.error(errorText(new Error(res.code)));
      await router.invalidate();
      return res.ok;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, save };
}

export function Owner({ data }: { data: OrderData }) {
  const { busy, save } = useSave();
  const o = data.order;
  if (!data.canUpdate) return <>{o.ownerName ?? "No owner"}</>;
  // An owner who can no longer sign in is still shown until someone else is picked.
  const known = o.ownerId && !data.staff.some((s) => s.id === o.ownerId) ? [{ id: o.ownerId, name: o.ownerName ?? "Unknown" }] : [];
  return (
    <Choice
      id="ord-owner"
      value={o.ownerId ?? NO_OWNER}
      disabled={busy}
      onChange={(v) => void save(() => setOwnerFn({ data: { id: o.id, userId: v === NO_OWNER ? null : v } }), "Owner saved")}
      placeholder="No owner"
      options={[{ value: NO_OWNER, label: "No owner" }, ...[...known, ...data.staff].map((s) => ({ value: s.id, label: s.name }))]}
    />
  );
}

export function Address({ data }: { data: OrderData }) {
  const { busy, save } = useSave();
  const [adding, setAdding] = useState(false);
  const o = data.order;
  const editable = data.canUpdate && (o.status === "active" || o.status === "pending");
  return (
    <div className="grid gap-2">
      <span>{o.addressText ?? "—"}</span>
      {editable && data.addresses.length ? (
        <Choice
          id="ord-address"
          value={o.addressId ?? ""}
          disabled={busy}
          onChange={(addressId) => void save(() => setAddressFn({ data: { id: o.id, addressId } }), "Address saved")}
          placeholder="Deliver somewhere else"
          options={data.addresses.map((a) => ({ value: a.id, label: a.label }))}
        />
      ) : null}
      {editable && data.canAddAddress ? (
        <Button size="sm" variant="ghost" className="justify-start px-0" onClick={() => setAdding(true)}>
          Add an address
        </Button>
      ) : null}
      {adding ? <AddressDialog customerId={o.customerId} first={!data.addresses.length} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

export function Notes({ data }: { data: OrderData }) {
  const { busy, save } = useSave();
  const o = data.order;
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  return (
    <div className="grid justify-items-start gap-1">
      <span className="whitespace-pre-wrap">{o.notes ?? "—"}</span>
      {data.canUpdate ? (
        <Button
          size="sm"
          variant="ghost"
          className="px-0"
          aria-label="Edit notes"
          onClick={() => {
            setNotes(o.notes ?? "");
            setOpen(true);
          }}
        >
          Edit
        </Button>
      ) : null}
      <ResponsiveDialog open={open} onOpenChange={setOpen} title="Order notes">
        <div className="grid gap-3">
          <Textarea aria-label="Order notes" maxLength={2000} rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void save(() => setNotesFn({ data: { id: o.id, notes } }), "Notes saved").then((ok) => ok && setOpen(false))}>
              Save
            </Button>
          </div>
        </div>
      </ResponsiveDialog>
    </div>
  );
}

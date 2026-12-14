import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@foundry/ui/alert-dialog";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { Link, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { removeAddressFn, saveAddressFn, setDefaultAddressFn } from "../../../lib/subscribe/account/account.fns";
import type { SavedAddress } from "../../../lib/subscribe/account/service";
import { CARD } from "../../home/parts";
import { type AddressValues, AddressFields } from "../delivery-form";
import { Field } from "../field";
import { useSheet, useSheetSide } from "../use-sheet";

const ERRORS = {
  too_many: "You can save 10 addresses. Delete one first.",
  not_found: "That address is no longer there.",
  signed_out: "Your session ended. Reload the page and sign in again.",
};
const FAILED = "Something went wrong. Try again.";
const ACTION = "min-h-11 rounded-full";

export function AddressBook({ addresses }: { addresses: SavedAddress[] }) {
  const side = useSheetSide();
  const router = useRouter();
  const sheet = useSheet<SavedAddress | "new">();
  const editing = sheet.value;
  const [deleting, setDeleting] = useState<SavedAddress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(write: () => Promise<{ ok: true } | { ok: false; code: keyof typeof ERRORS }>) {
    setError(null);
    setPending(true);
    try {
      const res = await write();
      if (!res.ok) setError(ERRORS[res.code]);
      await router.invalidate();
    } catch {
      setError(FAILED);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="type-body-s text-muted-foreground">
        A change here applies to new orders only. To change where a running plan goes,{" "}
        <Link to="/app/support" search={{ order: undefined }} className="font-semibold text-brand underline">
          contact support
        </Link>
        .
      </p>
      {addresses.length === 0 ? <p className={cn(CARD, "p-5 type-body text-muted-foreground")}>No saved address yet.</p> : null}
      <ul className="flex flex-col gap-3">
        {addresses.map((a) => (
          <li key={a.id} className={cn(CARD, "flex flex-col gap-2 p-5")}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="type-body font-semibold break-words">{a.label}</h3>
              {a.isDefault ? <span className="rounded-full bg-tint px-3 py-1 type-caption font-semibold text-brand">Default</span> : null}
            </div>
            <p className="type-body-s break-words text-muted-foreground">{[a.building, a.street, a.area, a.emirate].filter(Boolean).join(", ")}</p>
            {a.instructions ? <p className="type-caption break-words text-muted-foreground">{a.instructions}</p> : null}
            <div className="flex flex-wrap gap-2">
              {a.isDefault ? null : (
                <Button variant="outline" className={ACTION} disabled={pending} onClick={() => run(() => setDefaultAddressFn({ data: { id: a.id } }))}>
                  Make default
                </Button>
              )}
              <Button variant="outline" className={ACTION} disabled={pending} onClick={() => sheet.show(a)} aria-label={`Edit ${a.label}, ${a.building}`}>
                Edit
              </Button>
              <Button variant="ghost" className={cn(ACTION, "text-destructive")} disabled={pending} onClick={() => setDeleting(a)} aria-label={`Delete ${a.label}, ${a.building}`}>
                Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="h-12 w-full rounded-full" onClick={() => sheet.show("new")}>
        Add address
      </Button>

      <Sheet side={side} open={sheet.open} onOpenChange={(open) => !open && sheet.hide()}>
        <SheetContent className="max-h-[90dvh] overflow-y-auto">
          <div className="mx-auto flex w-full max-w-lg flex-col gap-4 p-5">
            <SheetTitle>{editing === "new" ? "Add address" : "Edit address"}</SheetTitle>
            {editing ? (
              <AddressForm
                key={sheet.turn}
                address={editing === "new" ? null : editing}
                onSaved={async () => {
                  sheet.hide();
                  await router.invalidate();
                }}
              />
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this address?</AlertDialogTitle>
            <AlertDialogDescription>{deleting ? [deleting.building, deleting.area].join(", ") : ""}. Plans already running keep their address.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" className={ACTION} />}>Keep</AlertDialogClose>
            <Button
              variant="destructive"
              className={ACTION}
              disabled={pending}
              onClick={async () => {
                const id = deleting!.id;
                await run(() => removeAddressFn({ data: { id } }));
                setDeleting(null);
              }}
            >
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AddressForm({ address, onSaved }: { address: SavedAddress | null; onSaved: () => Promise<void> }) {
  const [label, setLabel] = useState(address?.label ?? "Home");
  const [isDefault, setDefault] = useState(address?.isDefault ?? false);
  const [v, setV] = useState<AddressValues>({
    building: address?.building ?? "",
    street: address?.street ?? "",
    area: address?.area ?? "",
    emirate: address?.emirate ?? "Dubai",
    instructions: address?.instructions ?? "",
  });
  const [errors, setErrors] = useState<{ building?: string; area?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const check = (key: "building" | "area") => {
    const ok = v[key].trim() !== "";
    setErrors((now) => ({ ...now, [key]: ok ? undefined : key === "building" ? "Enter the building or villa." : "Enter the area." }));
    return ok;
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if ((["building", "area"] as const).filter((k) => !check(k)).length) return;
    setPending(true);
    try {
      const res = await saveAddressFn({ data: { id: address?.id, address: { ...v, label: label.trim() || "Home" }, isDefault } });
      if (res.ok) return await onSaved();
      setError(ERRORS[res.code]);
    } catch {
      setError(FAILED);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Name this address" placeholder="Home, Work" maxLength={32} value={label} onChange={(e) => setLabel(e.target.value)} />
      <AddressFields value={v} set={(key) => (e) => setV((now) => ({ ...now, [key]: e.target.value }))} errors={errors} check={check} />
      {address?.isDefault ? null : (
        <label className="flex min-h-11 items-center gap-3 type-body-s font-medium">
          <input type="checkbox" checked={isDefault} onChange={(e) => setDefault(e.target.checked)} className="size-5 accent-brand" />
          Use as my default address
        </label>
      )}
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending}>
        {pending ? "Saving" : "Save address"}
      </Button>
    </form>
  );
}

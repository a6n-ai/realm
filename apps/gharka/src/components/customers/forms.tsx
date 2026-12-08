import { FormError } from "@foundry/console/form-error";
import { Button } from "@foundry/ui/button";
import { Checkbox } from "@foundry/ui/checkbox";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { Textarea } from "@foundry/ui/textarea";
import { toast } from "@foundry/ui/toast";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { addAddressFn, createCustomerFn, updateCustomerFn } from "../../lib/customers/customers.fns";
import { EMIRATES, SOURCES } from "../../lib/customers/schemas";
import type { CustomerDetail } from "../../lib/customers/service";
import { errorText } from "../../lib/error-copy";
import { ResponsiveDialog } from "../responsive-dialog";

const SOURCE_LABEL: Record<(typeof SOURCES)[number], string> = {
  website: "Website",
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  referral: "Referral",
  "walk-in": "Walk-in",
  other: "Other",
};
export const sourceLabel = (s: string | null) => (s && s in SOURCE_LABEL ? SOURCE_LABEL[s as keyof typeof SOURCE_LABEL] : "—");

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function Choice<T extends string>({ id, value, options, onChange, placeholder }: { id: string; value: T | ""; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; placeholder: string }) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as T)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={placeholder}>{options.find((o) => o.value === value)?.label ?? placeholder}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// Shared submit plumbing: the server answers { ok } or a refusal code.
function useSubmit<T>(run: () => Promise<{ ok: true; id: string } | { ok: false; code: string }>, done: (id: string) => T) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await run();
      if (!res.ok) return setError(errorText(new Error(res.code)));
      await router.invalidate();
      done(res.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }
  return { submit, error, pending };
}

type Address = { label: string; building: string; street: string; area: string; emirate: (typeof EMIRATES)[number]; instructions: string };
const BLANK_ADDRESS: Address = { label: "Home", building: "", street: "", area: "", emirate: "Dubai", instructions: "" };

function AddressFields({ value, onChange, required }: { value: Address; onChange: (a: Address) => void; required: boolean }) {
  const set = (k: keyof Address) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="adr-building" label="Building or villa, flat">
        <Input id="adr-building" required={required} value={value.building} onChange={set("building")} placeholder="Marina Heights, 1204" />
      </Field>
      <Field id="adr-street" label="Street (optional)">
        <Input id="adr-street" value={value.street} onChange={set("street")} />
      </Field>
      <Field id="adr-area" label="Area">
        <Input id="adr-area" required={required} value={value.area} onChange={set("area")} placeholder="Dubai Marina" />
      </Field>
      <Field id="adr-emirate" label="Emirate">
        <Choice id="adr-emirate" value={value.emirate} options={EMIRATES.map((e) => ({ value: e, label: e }))} onChange={(emirate) => onChange({ ...value, emirate })} placeholder="Emirate" />
      </Field>
      <Field id="adr-label" label="Label">
        <Input id="adr-label" required={required} value={value.label} onChange={set("label")} />
      </Field>
      <Field id="adr-notes" label="Note for the driver (optional)">
        <Input id="adr-notes" value={value.instructions} onChange={set("instructions")} placeholder="Gate code, landmark" />
      </Field>
    </div>
  );
}

const addressPayload = (a: Address) => ({ ...a, street: a.street || undefined, instructions: a.instructions || undefined });

function Actions({ pending, onClose, label }: { pending: boolean; onClose: () => void; label: string }) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : label}
      </Button>
    </div>
  );
}

/** New customer, or edit one when `customer` is given. */
export function CustomerDialog({ customer, onClose, onCreated }: { customer?: CustomerDetail; onClose: () => void; onCreated?: (id: string) => void }) {
  const [form, setForm] = useState({
    name: customer?.name ?? "",
    email: customer?.email ?? "",
    phone: customer?.phone ?? "",
    source: (customer?.source ?? "") as (typeof SOURCES)[number] | "",
    dietary: customer?.dietary ?? "",
    notes: customer?.notes ?? "",
  });
  const [withAddress, setWithAddress] = useState(false);
  const [address, setAddress] = useState(BLANK_ADDRESS);
  const fields = { ...form, source: form.source || undefined };
  const { submit, error, pending } = useSubmit(
    () =>
      customer
        ? updateCustomerFn({ data: { id: customer.id, ...fields } })
        : createCustomerFn({ data: { ...fields, address: withAddress ? addressPayload(address) : undefined } }),
    (id) => {
      toast.success(customer ? `${form.name} updated` : `${form.name} added`);
      onClose();
      if (!customer) onCreated?.(id);
    },
  );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={customer ? `Edit ${customer.name}` : "New customer"} description="A name, and an email or a phone number to reach them.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="cus-name" label="Name">
          <Input id="cus-name" required autoFocus value={form.name} onChange={set("name")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="cus-phone" label="Phone">
            <Input id="cus-phone" type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} placeholder="050 123 4567" />
          </Field>
          <Field id="cus-email" label="Email">
            <Input id="cus-email" type="email" value={form.email} onChange={set("email")} />
          </Field>
        </div>
        <Field id="cus-source" label="How they found us">
          <Choice id="cus-source" value={form.source} options={SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} onChange={(source) => setForm({ ...form, source })} placeholder="Pick one" />
        </Field>
        <Field id="cus-dietary" label="Dietary needs and allergies">
          <Textarea id="cus-dietary" rows={2} value={form.dietary} onChange={set("dietary")} placeholder="No peanuts, Jain on Tuesdays" />
        </Field>
        <Field id="cus-notes" label="Notes">
          <Textarea id="cus-notes" rows={2} value={form.notes} onChange={set("notes")} />
        </Field>
        {customer ? null : (
          <>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={withAddress} onCheckedChange={(v) => setWithAddress(v === true)} />
              Add a delivery address now
            </label>
            {withAddress ? <AddressFields value={address} onChange={setAddress} required /> : null}
          </>
        )}
        <FormError error={error} />
        <Actions pending={pending} onClose={onClose} label={customer ? "Save" : "Add customer"} />
      </form>
    </ResponsiveDialog>
  );
}

export function AddressDialog({ customerId, first, onClose }: { customerId: string; first: boolean; onClose: () => void }) {
  const [address, setAddress] = useState(BLANK_ADDRESS);
  const [isDefault, setIsDefault] = useState(first);
  const { submit, error, pending } = useSubmit(
    () => addAddressFn({ data: { ...addressPayload(address), customerId, isDefault } }),
    () => {
      toast.success("Address added");
      onClose();
    },
  );
  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="Add address" description="Deliveries go to the default address.">
      <form onSubmit={submit} className="grid gap-4">
        <AddressFields value={address} onChange={setAddress} required />
        {first ? null : (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={isDefault} onCheckedChange={(v) => setIsDefault(v === true)} />
            Make this the default address
          </label>
        )}
        <FormError error={error} />
        <Actions pending={pending} onClose={onClose} label="Add address" />
      </form>
    </ResponsiveDialog>
  );
}

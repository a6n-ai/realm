import { Label } from "@foundry/ui/label";
import { Button } from "@foundry/ui/button";
import { Textarea } from "@foundry/ui/textarea";
import { type FormEvent, useState } from "react";
import { normalizePhone } from "../../lib/customers/phone";
import { EMIRATES } from "../../lib/customers/schemas";
import type { Profile } from "../../lib/subscribe/customer";
import { saveDeliveryFn } from "../../lib/subscribe/me.fns";
import { Field, PhoneField } from "./field";

const ERRORS = {
  phone_taken: "We could not save this number. Please contact us.",
  invalid: "Enter a phone number we can call.",
  signed_out: "You were signed out. Reload the page and sign in again.",
};
const REQUIRED = { phone: "Enter a phone number we can call.", building: "Enter your building or villa.", area: "Enter your area." };
const LOCKED = "To change this, contact us.";

export function DeliveryForm({ profile, onSaved, submitLabel = "Save and continue" }: { profile: Profile; onSaved: () => void | Promise<void>; submitLabel?: string }) {
  const [v, setV] = useState({
    name: profile.name,
    phone: profile.phone ?? "",
    dietary: profile.dietary ?? "",
    building: profile.address?.building ?? "",
    street: profile.address?.street ?? "",
    area: profile.address?.area ?? "",
    emirate: profile.address?.emirate ?? ("Dubai" as (typeof EMIRATES)[number]),
    instructions: profile.address?.instructions ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof REQUIRED, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV((now) => ({ ...now, [key]: e.target.value }));

  const check = (key: keyof typeof REQUIRED) => {
    const ok = key === "phone" ? normalizePhone(v.phone) !== null : v[key].trim() !== "";
    setErrors((now) => ({ ...now, [key]: ok ? undefined : REQUIRED[key] }));
    return ok;
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setError(null);
    const bad = (["phone", "building", "area"] as const).filter((k) => !check(k));
    if (bad.length) return form.querySelector<HTMLInputElement>(`[name="${bad[0]}"]`)?.focus();
    setPending(true);
    try {
      const { name, phone, dietary, ...address } = v;
      const res = await saveDeliveryFn({ data: { name: profile.ownName && name.trim() ? name : undefined, phone, dietary: dietary || undefined, address: { label: profile.address?.label ?? "Home", ...address } } });
      if (res.ok) return await onSaved();
      setError(ERRORS[res.code]);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 max-sm:gap-3">
      <Field label="Name" autoComplete="name" maxLength={80} value={v.name} readOnly={!profile.ownName} hint={profile.ownName ? undefined : LOCKED} onChange={set("name")} />
      {profile.phone ? (
        <Field label="Phone" name="phone" type="tel" value={v.phone} readOnly hint={LOCKED} />
      ) : (
        <PhoneField label="Phone" value={v.phone} onChange={(phone) => setV((now) => ({ ...now, phone }))} onBlur={() => v.phone && check("phone")} error={errors.phone} />
      )}
      <AddressFields value={v} set={set} errors={errors} check={check} />
      <label className="flex flex-col gap-1.5 type-label font-medium">
        Allergies or foods you do not eat (optional)
        <Textarea value={v.dietary} maxLength={1000} readOnly={Boolean(profile.dietary)} onChange={set("dietary")} rows={2} className="min-h-16 max-sm:min-h-11 rounded-xl bg-card" />
      </label>
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending}>
        {pending ? "Saving" : submitLabel}
      </Button>
    </form>
  );
}

export type AddressValues = { building: string; street: string; area: string; emirate: (typeof EMIRATES)[number]; instructions: string };

export function AddressFields({
  value: v,
  set,
  errors,
  check,
}: {
  value: AddressValues;
  set: (key: keyof AddressValues) => (e: { target: { value: string } }) => void;
  errors: { building?: string; area?: string };
  check: (key: "building" | "area") => unknown;
}) {
  return (
    <>
      <div className="grid grid-cols-[3fr_2fr] items-start gap-3 sm:grid-cols-1 sm:gap-4">
        <Field label="Building or villa" name="building" autoComplete="address-line1" value={v.building} onChange={set("building")} onBlur={() => check("building")} error={errors.building} />
        <Field label="Street (optional)" autoComplete="address-line2" value={v.street} onChange={set("street")} />
      </div>
      <div className="grid grid-cols-2 items-start gap-3">
        <Field label="Area" name="area" autoComplete="address-level2" value={v.area} onChange={set("area")} onBlur={() => check("area")} error={errors.area} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="emirate" className="type-label font-medium">
            Emirate
          </Label>
          <select id="emirate" value={v.emirate} onChange={set("emirate")} className="h-11 rounded-xl border border-input bg-card px-3 type-body focus-visible:outline-2 focus-visible:outline-ring">
            {EMIRATES.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex flex-col gap-1.5 type-label font-medium">
        Note for the driver (optional)
        <Textarea value={v.instructions} maxLength={500} onChange={set("instructions")} rows={2} className="min-h-16 max-sm:min-h-11 rounded-xl bg-card" />
      </label>
    </>
  );
}

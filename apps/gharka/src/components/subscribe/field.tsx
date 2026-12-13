import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { PhoneInput } from "@foundry/ui/phone-input";
import { type ComponentProps, useId } from "react";
import { PHONE_COUNTRY } from "../../lib/customers/phone";

/** A labelled input with its error beside it, in the public look. */
export function Field({ label, error, hint, ...input }: ComponentProps<typeof Input> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="type-label font-medium">
        {label}
      </Label>
      <Input id={id} className="h-11 rounded-xl bg-card" aria-invalid={Boolean(error)} aria-describedby={note ? `${id}-note` : undefined} {...input} />
      {note ? (
        <p id={`${id}-note`} role={error ? "alert" : undefined} className={error ? "type-caption text-destructive" : "type-caption text-muted-foreground"}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** A phone with its country picker, starting on the kitchen's country. Gives +<country><number>. */
export function PhoneField({ label, value, onChange, onBlur, error }: { label: string; value: string; onChange: (phone: string) => void; onBlur?: () => void; error?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="type-label font-medium">
        {label}
      </Label>
      <PhoneInput
        id={id}
        name="phone"
        autoComplete="tel"
        defaultCountry={PHONE_COUNTRY.iso}
        value={value || undefined}
        onChange={onChange}
        onBlur={onBlur}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-note` : undefined}
        // Important: styles.css sizes and rounds bare inputs outside any layer.
        className="[&_button]:h-11 [&_button]:rounded-s-xl [&_button]:bg-card [&_input]:h-11! [&_input]:rounded-s-none! [&_input]:rounded-e-xl!"
      />
      {error ? (
        <p id={`${id}-note`} role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

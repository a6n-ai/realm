import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { type ComponentProps, useId } from "react";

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

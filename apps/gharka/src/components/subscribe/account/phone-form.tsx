import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { saveProfileFn } from "../../../lib/subscribe/account/account.fns";
import { CARD } from "../../home/parts";
import { Field, PhoneField } from "../field";
import { ERRORS, LOCKED } from "./profile-form";

export function PhoneForm({ phone }: { phone: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const res = await saveProfileFn({ data: { phone: value } });
      setNote(res.ok ? { error: false, text: "Saved." } : { error: true, text: ERRORS[res.code] });
      if (res.ok) await router.invalidate();
    } catch {
      setNote({ error: true, text: "Something went wrong. Try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={cn(CARD, "flex flex-col gap-4 p-5 sm:p-8")}>
      {phone ? (
        <Field label="Phone" type="tel" value={phone} readOnly hint={LOCKED} />
      ) : (
        <PhoneField
          label="Phone"
          value={value}
          onChange={(next) => {
            setNote(null);
            setValue(next ?? "");
          }}
        />
      )}
      {note ? (
        <p role={note.error ? "alert" : "status"} className={cn("type-caption", note.error ? "text-destructive" : "text-muted-foreground")}>
          {note.text}
        </p>
      ) : null}
      {phone ? null : (
        <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending || !value}>
          {pending ? "Saving" : "Save"}
        </Button>
      )}
    </form>
  );
}

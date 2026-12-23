import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Textarea } from "@foundry/ui/textarea";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { saveProfileFn } from "../../../lib/subscribe/account/account.fns";
import type { Profile } from "../../../lib/subscribe/customer";
import { CARD } from "../../home/parts";
import { Field } from "../field";

export const ERRORS = {
  phone_taken: "We could not save this number. Please contact us.",
  invalid: "Enter a phone number we can call.",
  signed_out: "Your session ended. Reload the page and sign in again.",
};
export const LOCKED = "To change this, contact us.";

export function ProfileForm({ email, profile }: { email: string; profile: Profile }) {
  const router = useRouter();
  const [v, setV] = useState({ name: profile.name, dietary: profile.dietary ?? "" });
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const set = (key: keyof typeof v) => (value: string) => {
    setNote(null);
    setV((now) => ({ ...now, [key]: value }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const res = await saveProfileFn({ data: { name: (profile.ownName && v.name.trim()) || undefined, dietary: v.dietary || undefined } });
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
      <Field label="Name" autoComplete="name" maxLength={80} value={v.name} readOnly={!profile.ownName} hint={profile.ownName ? undefined : LOCKED} onChange={(e) => set("name")(e.target.value)} />
      <Field label="Email" type="email" value={email} readOnly hint="You sign in with this." />
      <label className="flex flex-col gap-1.5 type-label font-medium">
        Allergies or food you avoid (optional)
        <Textarea value={v.dietary} maxLength={1000} readOnly={Boolean(profile.dietary)} onChange={(e) => set("dietary")(e.target.value)} rows={2} className="min-h-16 rounded-xl bg-card" />
        {profile.dietary ? <span className="type-caption font-normal text-muted-foreground">{LOCKED}</span> : null}
      </label>
      {note ? (
        <p role={note.error ? "alert" : "status"} className={cn("type-caption", note.error ? "text-destructive" : "text-muted-foreground")}>
          {note.text}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending}>
        {pending ? "Saving" : "Save"}
      </Button>
    </form>
  );
}

import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { saveProfileFn } from "../../../lib/subscribe/account/account.fns";
import { CARD } from "../../home/parts";
import { PhoneField } from "../field";
import { normalizePhone } from "../../../lib/customers/phone";
import { ERRORS } from "./profile-form";
import { showError } from "@foundry/ui/toast";

export function PhoneForm({ phone }: { phone: string | null }) {
  const router = useRouter();
  const saved = normalizePhone(phone ?? "") ?? "";
  const [value, setValue] = useState(saved);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const res = await saveProfileFn({ data: { phone: value } });
      if (!res.ok) return showError(ERRORS[res.code]);
      setDone(true);
      await router.invalidate();
    } catch {
      showError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={cn(CARD, "flex flex-col gap-4 p-5 sm:p-8")}>
      <PhoneField
        label="Phone"
        value={value}
        onChange={(next) => {
          setDone(false);
          setValue(next ?? "");
        }}
      />
      {done ? (
        <p role="status" className="type-caption text-muted-foreground">
          Saved.
        </p>
      ) : null}
      <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending || !value || value === saved}>
        {pending ? "Saving" : "Save"}
      </Button>
    </form>
  );
}

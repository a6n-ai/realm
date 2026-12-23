import { FormError } from "@foundry/ui/admin/form-error";
import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";

type Refusal = { ok: false; code: string; message?: string };

// A refusal stays in the form with what was typed; only a success reloads the page and calls `done`.
export function useSubmit<R extends { ok: true }>(run: () => Promise<R | Refusal>, success: string, done: (res: R) => void) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await run();
      if (!res.ok) return setError(res.message ?? errorText(new Error(res.code)));
      toast.success(success);
      await router.invalidate();
      done(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }
  return { submit, error, pending };
}

export function Actions({ onClose, pending, label }: { onClose: () => void; pending: boolean; label: string }) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" disabled={pending}>
        {label}
      </Button>
    </div>
  );
}

export function FormDialog<R extends { ok: true }>({
  title,
  description,
  label = "Save",
  run,
  success,
  done,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  label?: string;
  run: () => Promise<R | Refusal>;
  success: string;
  done?: (res: R) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { submit, error, pending } = useSubmit(run, success, done ?? onClose);
  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={title} description={description}>
      <form onSubmit={submit} className="grid gap-4">
        {children}
        <FormError error={error} />
        <Actions onClose={onClose} pending={pending} label={pending ? "Saving…" : label} />
      </form>
    </ResponsiveDialog>
  );
}

import { passwordSchema } from "@foundry/commons";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { AuthCard, appAuthUi } from "../components/auth/auth-kit";
import { errorText } from "../lib/error-copy";
import { getShell, setPasswordFn } from "../lib/auth/shell.fns";
import { showError } from "@foundry/ui/toast";

export const Route = createFileRoute("/set-password")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (!shell) throw redirect({ to: "/login" });
    if (shell.user.passwordSet) throw redirect({ to: "/inquiries" });
  },
  component: SetPasswordPage,
});

function SetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const Button = appAuthUi.Button!;
  const Field = appAuthUi.Field!;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) return showError(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
    if (password !== confirm) return showError("Passwords do not match.");
    setPending(true);
    try {
      const res = await setPasswordFn({ data: { password } });
      if (!res.ok) return showError(errorText(new Error(res.code)));
      await router.invalidate();
      await router.navigate({ to: "/inquiries" });
    } catch (err) {
      showError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard title="Set your password" text="You will use it to log in from now on.">
          <form method="post" onSubmit={submit} className="flex flex-col gap-3">
            <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <Field label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            <Button type="submit" pending={pending}>
              Save password
            </Button>
          </form>
    </AuthCard>
  );
}

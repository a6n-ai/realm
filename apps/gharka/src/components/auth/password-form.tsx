import { authErrorMessage } from "@foundry/auth-ui";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { authClient } from "../../lib/auth/client";
import { AUTH_QUIET_LINK, appAuthUi } from "./auth-kit";

export function PasswordForm({ onDone, defaultEmail }: { onDone: () => void | Promise<void>; defaultEmail: string }) {
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const Button = appAuthUi.Button!;
  const Field = appAuthUi.Field!;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await authClient.signIn.email({ email, password });
      if (res.error) return setError(authErrorMessage(res.error, "password"));
      await onDone();
    } finally {
      setPending(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" pending={pending}>
        Continue with password
      </Button>
      <Link to="/app/forgot-password" className={AUTH_QUIET_LINK}>
        Forgot password?
      </Link>
    </form>
  );
}

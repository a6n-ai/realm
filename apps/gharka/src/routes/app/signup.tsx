import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useCallback, useState, type FormEvent } from "react";
import { AUTH_QUIET_LINK, AuthCard, appAuthUi } from "../../components/auth/auth-kit";
import { TurnstileWidget } from "../../components/auth/turnstile-widget";
import { landingFor } from "../../lib/auth/redirect";
import { getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn, signUpFn } from "../../lib/auth/sign-up.fns";

const ERRORS = {
  captcha: "The security check failed. Try again.",
  rate_limited: "Too many attempts. Wait an hour and try again.",
  invalid: "Enter your name (80 characters at most) and a valid email address.",
};
const CHECK_UNAVAILABLE = "The security check did not load. Check your connection and reload the page.";

export const Route = createFileRoute("/app/signup")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (shell) throw redirect({ to: landingFor(shell) });
  },
  loader: () => getSignUpConfigFn(),
  component: SignUpPage,
});

function SignUpPage() {
  const { siteKey } = Route.useLoaderData();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const checkFailed = useCallback(() => setError(CHECK_UNAVAILABLE), []);
  const Button = appAuthUi.Button!;
  const Field = appAuthUi.Field!;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await signUpFn({ data: { name, email, turnstileToken: token } });
      if (res.ok) return await router.navigate({ to: "/app/login", search: { email: email.trim().toLowerCase(), sent: true } });
      setError(ERRORS[res.code]);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
    setToken("");
    setAttempt((n) => n + 1);
  }

  return (
    <AuthCard title="Create your account" text="We'll email you a code to sign in. No password needed.">
      <div data-page="app-signup" className="flex flex-col gap-3">
        {siteKey ? (
          <form method="post" onSubmit={submit} className="flex flex-col gap-3">
            <Field label="Name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required />
            <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <TurnstileWidget key={attempt} siteKey={siteKey} onToken={setToken} onError={checkFailed} />
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="submit" pending={pending} disabled={!token}>
              Create account
            </Button>
          </form>
        ) : (
          <p role="status" className="text-center text-sm text-muted-foreground">
            Sign-up is not available right now.
          </p>
        )}
        <Link to="/app/login" className={AUTH_QUIET_LINK}>
          Already have an account? Log in
        </Link>
      </div>
    </AuthCard>
  );
}

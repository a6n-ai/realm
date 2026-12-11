import { authErrorMessage, EmailCodeSignIn } from "@foundry/auth-ui";
import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AUTH_QUIET_LINK, AuthCard, appAuthUi } from "../../components/auth/auth-kit";
import { authClient } from "../../lib/auth/client";
import { safeRedirect } from "../../lib/auth/redirect";
import { getShell } from "../../lib/auth/shell.fns";
import { getSiteUrls } from "../../lib/site.fns";

type LoginSearch = { email?: string; invited?: boolean; sent?: boolean; redirect?: string };

export const Route = createFileRoute("/app/login")({
  validateSearch: (s: Record<string, unknown>): LoginSearch => ({
    email: typeof s.email === "string" && s.email ? s.email : undefined,
    invited: s.invited === true || s.invited === 1 || s.invited === "1" ? true : undefined,
    sent: s.sent === true || s.sent === 1 || s.sent === "1" ? true : undefined,
    redirect: typeof s.redirect === "string" && s.redirect ? s.redirect : undefined,
  }),
  beforeLoad: async ({ search }) => {
    const shell = await getShell();
    if (!shell) return;
    // Staff must have a password; customers sign in by email code and may never set one.
    const needsPassword = shell.organization && !shell.user.passwordSet;
    throw redirect({ to: (needsPassword ? "/app/set-password" : safeRedirect(search.redirect)) as never });
  },
  loader: () => getSiteUrls(),
  component: LoginPage,
});

function PasswordForm({ onDone, defaultEmail }: { onDone: () => Promise<void>; defaultEmail: string }) {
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

function LoginPage() {
  const { publicUrl } = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();
  const [tab, setTab] = useState(search.invited || search.sent ? "code" : "password");
  const email = search.email ?? "";

  // Sign-up already mailed a code, and auth-ui has no "start on the code step" prop: submit its email form once
  // on arrival and swallow that one send, so the mailed code is not replaced by a second one.
  const codeBox = useRef<HTMLDivElement>(null);
  const alreadySent = useRef(search.sent ? email : "");
  useEffect(() => {
    if (alreadySent.current) codeBox.current?.querySelector("form")?.requestSubmit();
  }, []);
  const sendCode = async (to: string) => {
    if (to !== alreadySent.current) return authClient.emailOtp.sendVerificationOtp({ email: to, type: "sign-in" });
    alreadySent.current = "";
  };

  const done = async () => {
    await router.invalidate();
    await router.navigate({ to: safeRedirect(search.redirect) as never });
  };

  return (
    <AuthCard
      title={search.invited ? "Welcome to Gharka" : "Log in to Gharka"}
      text={search.invited ? "We'll email you a code to confirm it's you. Then you'll set your password." : undefined}
    >
      <div className="flex flex-col gap-3">
        {tab === "password" ? (
          <PasswordForm onDone={done} defaultEmail={email} />
        ) : (
          <div ref={codeBox}>
            <EmailCodeSignIn
              compact
              ui={appAuthUi}
              defaultEmail={email}
              onSendCode={sendCode}
              onVerify={(to, otp) => authClient.signIn.emailOtp({ email: to, otp })}
              onSuccess={done}
            />
          </div>
        )}
        <button type="button" className={AUTH_QUIET_LINK} onClick={() => setTab(tab === "password" ? "code" : "password")}>
          {tab === "password" ? "Use an email code instead" : "Sign in with password"}
        </button>
        <a href={new URL("/plan", publicUrl).href} className={AUTH_QUIET_LINK}>
          New here? Build your plan
        </a>
      </div>
    </AuthCard>
  );
}

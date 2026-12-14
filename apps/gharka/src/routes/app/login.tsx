import { LAST_USER_COOKIE } from "@foundry/auth/last-user";
import { authErrorMessage, ContinueAs } from "@foundry/auth-ui";
import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { AUTH_QUIET_LINK, AuthCard, appAuthUi } from "../../components/auth/auth-kit";
import { CodeStep } from "../../components/subscribe/sign-in";
import { authClient } from "../../lib/auth/client";
import { safeRedirect } from "../../lib/auth/redirect";
import { getLastUser, getShell } from "../../lib/auth/shell.fns";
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
  loader: async () => {
    const [urls, lastUser] = await Promise.all([getSiteUrls(), getLastUser()]);
    return { ...urls, lastUser };
  },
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

/** Ask for the address, mail a code, then the boxes. `sent`: sign-up mailed one already, so start on the boxes. */
function CodeForm({ email: start, sent, onDone, onBoxes }: { email: string; sent?: boolean; onDone: () => Promise<void>; onBoxes: (boxes: boolean) => void }) {
  const [email, setEmail] = useState(start);
  const [sentTo, setSentTo] = useState(sent && start ? start : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const Button = appAuthUi.Button!;
  const Field = appAuthUi.Field!;

  async function send(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const to = email.trim().toLowerCase();
      const res = await authClient.emailOtp.sendVerificationOtp({ email: to, type: "sign-in" });
      if (res.error) return setError(res.error.status === 429 ? "Too many attempts. Wait a minute and try again." : "Could not send a code. Try again.");
      setSentTo(to);
      onBoxes(true);
    } catch {
      setError("Could not send a code. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (sentTo)
    return (
      <CodeStep
        email={sentTo}
        onDone={onDone}
        onBack={() => {
          setSentTo(null);
          onBoxes(false);
        }}
      />
    );
  return (
    <form method="post" onSubmit={send} className="flex flex-col gap-3">
      <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" pending={pending}>
        Email me a code
      </Button>
    </form>
  );
}

type Mode = "welcome" | "code" | "password";

function LoginPage() {
  const { publicUrl, lastUser } = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();
  const [last, setLast] = useState(lastUser);
  // Someone sent here by a link or a protected page already knows why, so they skip "Welcome back".
  const linked = Boolean(search.invited || search.sent || search.email || search.redirect);
  const [mode, setMode] = useState<Mode>(last && !linked ? "welcome" : "code");
  const [email, setEmail] = useState(search.email ?? "");
  const [boxes, setBoxes] = useState(Boolean(search.sent && search.email));
  const planUrl = new URL("/plan", publicUrl).href;

  const done = async () => {
    await router.invalidate();
    await router.navigate({ to: safeRedirect(search.redirect) as never });
  };
  const open = (next: Mode, address = email) => {
    setEmail(address);
    setBoxes(false);
    setMode(next);
  };

  const head = search.invited
    ? { title: "Welcome to Gharka", text: "We'll email you a code to confirm it's you. Then you'll set your password." }
    : mode === "welcome"
      ? { title: "Welcome back!" }
      : mode === "password"
        ? { title: "Welcome back", text: "Sign in with your email and password." }
        : boxes
          ? { title: "Enter the code" }
          : { title: "Sign in", text: "Get a code by email." };

  return (
    <AuthCard home={publicUrl} {...head} below="Signed in, you can pause a day, change your meals and follow every delivery.">
      {mode === "welcome" && last ? (
        <ContinueAs
          ui={appAuthUi}
          user={last}
          onContinue={() => open(last.method === "password" ? "password" : "code", last.email)}
          onOther={() => open("code", "")}
          onForget={() => {
            document.cookie = `${LAST_USER_COOKIE}=; Max-Age=0; path=/`;
            setLast(null);
            open("code", "");
          }}
          getStarted={{ label: "New here? Build your plan", onClick: () => window.location.assign(planUrl) }}
        />
      ) : (
        <>
          {mode === "password" ? <PasswordForm onDone={done} defaultEmail={email} /> : <CodeForm email={email} sent={search.sent} onDone={done} onBoxes={setBoxes} />}
          <button type="button" className={AUTH_QUIET_LINK} onClick={() => open(mode === "password" ? "code" : "password")}>
            {mode === "password" ? "Email me a sign-in code instead" : "Sign in with password"}
          </button>
          <a href={planUrl} className={AUTH_QUIET_LINK}>
            New here? Build your plan
          </a>
        </>
      )}
    </AuthCard>
  );
}

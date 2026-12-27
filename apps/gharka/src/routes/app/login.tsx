import { LAST_USER_COOKIE } from "@foundry/auth/last-user";
import { ContinueAs } from "@foundry/auth-ui";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { AUTH_QUIET_LINK, AuthCard, appAuthUi } from "../../components/auth/auth-kit";
import { CodeForm } from "../../components/auth/code-form";
import { PasswordForm } from "../../components/auth/password-form";
import { useSignUpCode } from "../../components/auth/use-sign-up-code";
import { authClient } from "../../lib/auth/client";
import { safeRedirect } from "../../lib/auth/redirect";
import { getLastUser, getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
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
    const [urls, lastUser, config] = await Promise.all([getSiteUrls(), getLastUser(), getSignUpConfigFn()]);
    return { ...urls, lastUser, siteKey: config.siteKey };
  },
  component: LoginPage,
});

// Reaches existing accounts only: an unknown address gets no code, and no hint of that.
async function sendCode(email: string) {
  const res = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
  if (!res.error) return null;
  return res.error.status === 429 ? "Too many attempts. Wait a minute and try again." : "Could not send a code. Try again.";
}

type Mode = "welcome" | "code" | "password";

function LoginPage() {
  const { publicUrl, lastUser, siteKey } = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();
  const [last, setLast] = useState(lastUser);
  // Someone sent here by a link or a protected page already knows why, so they skip "Welcome back".
  const linked = Boolean(search.invited || search.sent || search.email || search.redirect);
  const [mode, setMode] = useState<Mode>(last && !linked ? "welcome" : "code");
  const [email, setEmail] = useState(search.email ?? "");
  const [boxes, setBoxes] = useState(Boolean(search.sent && search.email));
  const planUrl = new URL("/plan", publicUrl).href;
  const signUp = useSignUpCode(siteKey);

  // A new address gets an account and a code too: a friend after a referral link, or a customer staff added by hand.
  // Without the security check, or past its hourly limit, existing accounts can still sign in.
  const send = async (to: string) => {
    if (!signUp.checked) return sendCode(to);
    const res = await signUp.send({ name: "", email: to });
    if (res.ok) return null;
    if (res.code === "rate_limited") return sendCode(to);
    return res.code === "captcha" ? "The security check failed. Try again." : "Enter a valid email address.";
  };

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
          {mode === "password" ? (
            <PasswordForm onDone={done} defaultEmail={email} />
          ) : (
            <CodeForm Field={appAuthUi.Field!} email={email} onEmail={setEmail} send={send} gate={signUp.gate} ready={!siteKey || signUp.checked || signUp.failed} sent={search.sent} onDone={done} onStep={setBoxes} />
          )}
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

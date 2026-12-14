import { useCallback, useState } from "react";
import { signUpFn } from "../../lib/auth/sign-up.fns";
import type { EstimateChoices } from "../../lib/estimate/schemas";
import { AUTH_QUIET_LINK, appAuthUi } from "../auth/auth-kit";
import { CodeForm } from "../auth/code-form";
import { PasswordForm } from "../auth/password-form";
import { TurnstileWidget } from "../auth/turnstile-widget";
import { Field } from "./field";

const ERRORS = {
  captcha: "The security check failed. Try again.",
  rate_limited: "Too many attempts. Wait an hour and try again.",
  invalid: "Enter your name (up to 80 characters) and a valid email address.",
};
const BAD_EMAIL = "Enter a valid email address.";
const SWITCH = `${AUTH_QUIET_LINK} min-h-11`;

/**
 * Email (and a name for checkout), then the emailed code, or a password where an account is expected.
 * Stays on the page, so the choices in the URL survive.
 */
export function SignIn({ siteKey, askName = true, draft, onDone }: { siteKey: string; askName?: boolean; draft?: EstimateChoices; onDone: () => void | Promise<void> }) {
  const [mode, setMode] = useState<"code" | "password">("code");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const checkFailed = useCallback(() => setLoadError("The security check did not load. Check your internet connection and reload the page."), []);

  if (mode === "password") {
    return (
      <div className="flex flex-col gap-3 [&_[data-slot=button]]:h-12 [&_[data-slot=button]]:rounded-full [&_[data-slot=input]]:h-12 [&_[data-slot=input]]:rounded-2xl">
        <PasswordForm defaultEmail={email} onDone={onDone} />
        <button type="button" className={SWITCH} onClick={() => setMode("code")}>
          Email me a sign-in code instead
        </button>
      </div>
    );
  }

  if (!siteKey) {
    return (
      <p role="status" className="type-body text-muted-foreground">
        Sign-up is not available right now.
      </p>
    );
  }

  const send = async (to: string) => {
    setLoadError(null);
    const res = await signUpFn({ data: { name, email: to, turnstileToken: token, draft } });
    // A Turnstile token is good once.
    setToken("");
    setAttempt((n) => n + 1);
    if (res.ok) return null;
    return res.code === "invalid" && !askName ? BAD_EMAIL : ERRORS[res.code];
  };

  return (
    <CodeForm
      Field={Field}
      email={email}
      onEmail={setEmail}
      send={send}
      onDone={onDone}
      ready={Boolean(token)}
      before={
        <>
          <p className="type-body-s text-muted-foreground">We will email you a code. You do not need a password.</p>
          {askName ? <Field label="Name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required /> : null}
        </>
      }
      gate={
        <>
          <TurnstileWidget key={attempt} siteKey={siteKey} onToken={setToken} onError={checkFailed} />
          {loadError ? (
            <p role="alert" className="type-caption text-destructive">
              {loadError}
            </p>
          ) : null}
        </>
      }
      // Only where an account is expected: checkout asks for a name and may be creating one.
      footer={
        askName ? null : (
          <button type="button" className={SWITCH} onClick={() => setMode("password")}>
            Sign in with password
          </button>
        )
      }
    />
  );
}

import { CodeOtp } from "@foundry/auth-ui";
import { Button } from "@foundry/ui/button";
import { type FormEvent, useCallback, useState } from "react";
import { authClient } from "../../lib/auth/client";
import { signUpFn } from "../../lib/auth/sign-up.fns";
import { TurnstileWidget } from "../auth/turnstile-widget";
import { Field } from "./field";

const ERRORS = {
  captcha: "The security check failed. Try again.",
  rate_limited: "Too many attempts. Wait an hour and try again.",
  invalid: "Enter your name (80 characters at most) and a valid email address.",
};
const BAD_EMAIL = "Enter a valid email address.";
const TOO_MANY = "Too many attempts. Wait a minute and try again.";
const FAILED = "Something went wrong. Try again.";
const SUBMIT = "h-12 w-full rounded-full";

/** Email (and a name for checkout), then the emailed code. Stays on the page, so the choices in the URL survive. */
export function SignIn({ siteKey, askName = true, onDone }: { siteKey: string; askName?: boolean; onDone: () => void | Promise<void> }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const checkFailed = useCallback(() => setError("The security check did not load. Check your connection and reload the page."), []);

  async function run(work: () => Promise<void>) {
    setError(null);
    setPending(true);
    try {
      await work();
    } catch {
      setError(FAILED);
    } finally {
      setPending(false);
    }
  }

  const send = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await signUpFn({ data: { name, email, turnstileToken: token } });
      if (res.ok) return setSentTo(email.trim().toLowerCase());
      setError(res.code === "invalid" && !askName ? BAD_EMAIL : ERRORS[res.code]);
      // A Turnstile token is good once.
      setToken("");
      setAttempt((n) => n + 1);
    });
  };

  if (!siteKey && !sentTo) {
    return (
      <p role="status" className="type-body text-muted-foreground">
        Sign-up is not available right now.
      </p>
    );
  }

  if (sentTo) {
    return (
      <CodeStep
        email={sentTo}
        onDone={onDone}
        onBack={() => {
          setSentTo(null);
          setError(null);
          setToken("");
          setAttempt((n) => n + 1);
        }}
      />
    );
  }

  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      <p className="type-body text-muted-foreground">We email you a code. No password needed.</p>
      {askName ? <Field label="Name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required /> : null}
      <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <TurnstileWidget key={attempt} siteKey={siteKey} onToken={setToken} onError={checkFailed} />
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className={SUBMIT} disabled={pending || !token}>
        {pending ? "Sending" : "Email me a code"}
      </Button>
    </form>
  );
}

/** The boxes for the emailed code, with resend. */
export function CodeStep({ email, onDone, onBack }: { email: string; onDone: () => void | Promise<void>; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(work: () => Promise<void>) {
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      await work();
    } catch {
      setError(FAILED);
    } finally {
      setPending(false);
    }
  }

  const verify = (otp: string) =>
    void run(async () => {
      const res = await authClient.signIn.emailOtp({ email, otp });
      if (res.error) return setError(res.error.status === 429 ? TOO_MANY : "That code is wrong or has expired.");
      await onDone();
    });

  // Not signUpFn: it allows three tries per address an hour, and a resend must not use them up.
  const resend = () =>
    void run(async () => {
      const res = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
      if (res.error) return setError("Could not send a new code. Wait a minute and try again.");
      setNotice("We sent a new code.");
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        verify(code);
      }}
      className="flex flex-col gap-4"
    >
      <p className="type-body">Enter the code we sent to {email}.</p>
      <div className="flex justify-center">
        <CodeOtp aria-label="Six-digit code" value={code} onChange={setCode} onComplete={verify} disabled={pending} aria-invalid={Boolean(error)} autoFocus />
      </div>
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="type-caption text-muted-foreground">
          {notice}
        </p>
      ) : null}
      <Button type="submit" size="lg" className={SUBMIT} disabled={pending || code.length < 6}>
        {pending ? "Checking" : "Sign in"}
      </Button>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="link" className="h-11 px-0" disabled={pending} onClick={resend}>
          Resend code
        </Button>
        <Button type="button" variant="link" className="h-11 px-0" onClick={onBack}>
          Use another email
        </Button>
      </div>
    </form>
  );
}

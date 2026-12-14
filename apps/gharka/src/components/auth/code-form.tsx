import { CodeOtp } from "@foundry/auth-ui";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { type ElementType, type FormEvent, type ReactNode, useState } from "react";
import { authClient } from "../../lib/auth/client";

const TOO_MANY = "Too many attempts. Wait a minute and try again.";
const FAILED = "Something went wrong. Try again.";
export const SUBMIT = "h-12 w-full rounded-full";


/** Email, then the emailed code. The code boxes open under the email, on the same card. */
export function CodeForm({
  Field,
  email,
  onEmail,
  send,
  onDone,
  sent = false,
  before,
  gate,
  ready = true,
  footer,
  onStep,
}: {
  /** The labelled input of the page: the website's or the sign-in card's. */
  Field: ElementType;
  email: string;
  onEmail: (email: string) => void;
  /** Mails the first code. Gives the message to show when it was not sent. */
  send: (email: string) => Promise<string | null>;
  onDone: () => void | Promise<void>;
  /** A code was mailed already, so start on the boxes. */
  sent?: boolean;
  /** Shown only until the code is sent: more fields, the security check, other ways in. */
  before?: ReactNode;
  gate?: ReactNode;
  ready?: boolean;
  footer?: ReactNode;
  onStep?: (boxes: boolean) => void;
}) {
  const [sentTo, setSentTo] = useState(sent && email ? email : null);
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
      const res = await authClient.signIn.emailOtp({ email: sentTo!, otp });
      if (res.error) return setError(res.error.status === 429 ? TOO_MANY : "That code is wrong or has expired.");
      await onDone();
    });

  // Not `send`: sign-up allows three tries per address an hour, and a resend must not use them up.
  const resend = () =>
    void run(async () => {
      const res = await authClient.emailOtp.sendVerificationOtp({ email: sentTo!, type: "sign-in" });
      if (res.error) return setError("Could not send a new code. Wait a minute and try again.");
      setNotice("We sent a new code.");
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (sentTo) return verify(code);
    void run(async () => {
      const to = email.trim().toLowerCase();
      const failure = await send(to);
      if (failure) return setError(failure);
      setSentTo(to);
      onStep?.(true);
    });
  };

  const back = () => {
    setSentTo(null);
    setCode("");
    setError(null);
    setNotice(null);
    onStep?.(false);
  };

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3">
      {sentTo ? null : before}
      <Field label="Email" type="email" autoComplete="email" value={sentTo ?? email} onChange={(e: { target: { value: string } }) => onEmail(e.target.value)} required readOnly={Boolean(sentTo)} />
      {sentTo ? null : gate}
      {/* grid-rows 0fr to 1fr animates to the content's real height. */}
      <div className={cn("grid transition-[grid-template-rows,opacity] duration-500 ease-soft motion-reduce:transition-none", sentTo ? "grid-rows-[1fr] opacity-100" : "-mt-3 grid-rows-[0fr] opacity-0")}>
        <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
          {sentTo ? (
            // p-1: room for the focused box's ring, which overflow-hidden would slice.
            <div className="flex flex-col items-center gap-3 p-1">
              <p className="type-body-s text-muted-foreground">Enter the code we sent to your email.</p>
              <CodeOtp aria-label="Six-digit code" value={code} onChange={setCode} onComplete={verify} disabled={pending} aria-invalid={Boolean(error)} autoFocus />
            </div>
          ) : null}
        </div>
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
      <Button type="submit" size="lg" className={SUBMIT} disabled={pending || (sentTo ? code.length < 6 : !ready)}>
        {sentTo ? (pending ? "Checking" : "Continue") : pending ? "Sending" : "Email me a code"}
      </Button>
      {sentTo ? (
        <div className="flex flex-wrap justify-center gap-x-6">
          <Button type="button" variant="link" className="h-11 px-0" disabled={pending} onClick={resend}>
            Resend code
          </Button>
          <Button type="button" variant="link" className="h-11 px-0" disabled={pending} onClick={back}>
            Use another email
          </Button>
        </div>
      ) : (
        footer
      )}
    </form>
  );
}

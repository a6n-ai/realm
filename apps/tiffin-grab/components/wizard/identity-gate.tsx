"use client";

import { GENERIC_CLIENT_ERROR, sanitizeClientError } from "@foundry/commons/util/client-error";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { OTP_CODE_REGEX, OTP_LENGTH, OTP_TTL_MINUTES } from "@foundry/commons";
import { emailSchema } from "@foundry/commons/util/email";
import { authClient, signIn } from "@/lib/auth/client";
import { getCaptchaToken, warmCaptchaOnInput } from "@/lib/auth/captcha-client";
import { checkExistingAccount, createCheckoutAccount, rememberReferralCode } from "@/lib/wizard/actions";
import { BottomBar, Button, Field, Label, Notice } from "@/components/kit";
import { AuthLegal, tiffinAuthUi } from "@/components/auth/auth-kit";
import { referralCodeInput } from "@/lib/referrals/cookie";
import { CodeOtp, EmailSuggestions, GoogleOneTap, GoogleSignInButton, ResendCode, oauthErrorMessage } from "@foundry/auth-ui";
import { newOrderHref } from "@/lib/wizard/selections";
import { publicAuthUrl } from "@/lib/runtime/env.public";

// Step zero of /subscribe for signed-out visitors, drawn in the wizard's own
// language (question headline, kit Field, one hero CTA) so it reads as the
// first step rather than a separate form.
//
// Every order needs an owner who can sign in — the activate page only takes a
// payment screenshot from the signed-in owner — so there is no guest path. An
// existing email gets a sign-in code; a new one first gets an account (name +
// email) and then the same code. Everything reveals in place on one screen. A
// verified code signs them in and hands off to /me/renew, the signed-in wizard.
// See .agents/docs/superpowers/specs/2026-09-08-subscribe-identity-gate-design.md.
//
// Phases: "email" -> "name" (new email only) -> "otp" -> /me/renew. "staff" is a
// dead end: a staff email cannot order, so it is sent to the dashboard sign-in.
type Phase = "email" | "name" | "otp" | "staff";

const COPY: Record<Phase, { title: string; body: string }> = {
  email: { title: "Start with your email.", body: "We'll send a 6-digit code to sign you in, or to set up your account if you're new." },
  name: { title: "Nice to meet you.", body: "Your orders, deliveries and payments will live in this account." },
  otp: { title: "Check your inbox.", body: "Enter the 6-digit code we just sent." },
  staff: { title: "That's a staff account.", body: "" },
};


export function IdentityGate({
  googleClientId = null,
  oauthError: initialOauthError = null,
  defaultReferralCode = "",
  next,
  onBack,
  intro,
}: {
  /** Where a signed-in visitor goes. Default: the signed-in wizard (/me/renew), carrying any quote in the URL. */
  next?: string;
  /** Back on the email phase. Default: leave to the home page. */
  onBack?: () => void;
  /** The email phase's headline and line, when the gate is not the first thing on the page. */
  intro?: { title: string; body: string };
  googleClientId?: string | null;
  oauthError?: string | null;
  /** From a share link's cookie; new customers only see the field. */
  defaultReferralCode?: string;
}) {
  const [oauthError, setOauthError] = useState(initialOauthError);
  const router = useRouter();
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<Phase>("email");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [referralCode, setReferralCode] = useState(defaultReferralCode);
  const [code, setCode] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ field: "email" | "name" | "referral" | "code" | "form"; message: string } | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const destination = () => next ?? newOrderHref(new URLSearchParams(window.location.search));
  const copy = phase === "email" && intro ? intro : COPY[phase];
  useEffect(() => warmCaptchaOnInput(), []);

  const reveal = reduced
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -4 } };

  function changeEmail() {
    setPhase("email");
    setCode("");
    setError(null);
    requestAnimationFrame(() => emailRef.current?.focus());
  }

  async function sendCode(to: string) {
    try {
      // The auth client reports a failed send (403, rate limit) as `error`, not a throw.
      const res = await authClient.emailOtp.sendVerificationOtp({ email: to, type: "sign-in" });
      if (res?.error) throw res.error;
      setPhase("otp");
      return true;
    } catch {
      setError({ field: "form", message: "We couldn't send the code. Check the email and try again." });
      return false;
    }
  }

  async function submitEmail() {
    const parsed = emailSchema.safeParse(email.trim());
    if (!parsed.success) return setError({ field: "email", message: "Enter a valid email, like you@gmail.com." });
    const clean = parsed.data;
    setEmail(clean);
    // Checked up front, where the field first shows, so a typo is fixed before anything else happens.
    if (referralCode.trim()) {
      const ref = await rememberReferralCode(referralCode);
      if (!ref.ok) return setError({ field: "referral", message: ref.error });
    }
    let status: Extract<Awaited<ReturnType<typeof checkExistingAccount>>, { status: unknown }>["status"];
    try {
      const res = await checkExistingAccount(clean, await getCaptchaToken());
      if ("error" in res) return setError({ field: "email", message: res.error });
      status = res.status;
    } catch (e) {
      return setError({ field: "email", message: sanitizeClientError(e) });
    }
    if (status === "staff") return setPhase("staff");
    if (status === "matched") {
      setIsNew(false);
      return void (await sendCode(clean));
    }
    setIsNew(true);
    setPhase("name");
  }

  async function submitName() {
    if (!fullName.trim()) return setError({ field: "name", message: "Enter your name as it should appear on deliveries." });
    // Checked first so a typo is fixed here, before the account exists.
    const ref = await rememberReferralCode(referralCode);
    if (!ref.ok) return setError({ field: "referral", message: ref.error });
    let status: Extract<Awaited<ReturnType<typeof createCheckoutAccount>>, { status: unknown }>["status"];
    try {
      const res = await createCheckoutAccount(email, fullName, await getCaptchaToken());
      if ("error" in res) return setError({ field: "name", message: res.error });
      status = res.status;
    } catch (e) {
      return setError({ field: "name", message: sanitizeClientError(e) });
    }
    if (status === "staff") return setPhase("staff");
    if (status === "invalid") return setError({ field: "form", message: "Check your name and email, then try again." });
    await sendCode(email);
  }

  async function verify(otp: string) {
    if (!OTP_CODE_REGEX.test(otp)) return setError({ field: "code", message: `Enter all ${OTP_LENGTH} digits.` });
    const result = await signIn.emailOtp({ email, otp });
    if (result?.error) return setError({ field: "code", message: "That code is wrong or expired. Try again or resend it." });
    // replace, not push: /subscribe redirects a signed-in customer back to /me/renew, so
    // leaving it in history turns the wizard's Back (and the phone's back gesture) into a loop.
    router.replace(destination(), { transitionTypes: ["nav-forward"] });
    router.refresh();
  }

  // `otp` comes straight from CodeOtp's onComplete: the `code` state set in the
  // same tick isn't readable here yet.
  async function onSubmit(e?: FormEvent, otp: string = code) {
    e?.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      if (phase === "email") await submitEmail();
      else if (phase === "name") await submitName();
      else if (phase === "otp") await verify(otp);
    } catch {
      setError({ field: "form", message: GENERIC_CLIENT_ERROR });
    } finally {
      setPending(false);
    }
  }

  // ResendCode treats a rejection as "send failed" and re-enables at once.
  async function resend() {
    setError(null);
    setCode("");
    if (!(await sendCode(email))) throw new Error("send failed");
  }

  // Bottom-bar Back: on the email phase it leaves the flow; later phases step back to the email.
  const back = () => (phase !== "email" ? changeEmail() : onBack ? onBack() : router.push("/"));

  const lockedEmail = phase !== "email";
  const cta = phase === "email" ? (intro ? "Continue with email" : "Continue") : phase === "name" ? "Send my code" : "Verify and continue";

  return (
    <form method="post" onSubmit={onSubmit} noValidate className={intro ? "max-w-md" : "max-w-md pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-0"}>
      <AnimatePresence mode="wait" initial={false}>
        <m.div key={phase} {...reveal} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
          <h2 className="c-h2">{phase === "otp" && !isNew ? "Welcome back." : copy.title}</h2>
          {copy.body ? <p className="c-body mt-1.5 text-pretty text-muted-foreground">{copy.body}</p> : null}
        </m.div>
      </AnimatePresence>

      <div className="mt-6 flex flex-col gap-5">
        {googleClientId && phase === "email" ? (
          <div className="flex flex-col gap-3">
            {/* One Tap signs returning customers in; a new address is refused
                (sign-in only) and pointed at the button below, which signs up. */}
            <GoogleOneTap
              start={() =>
                // Loaded on demand: One Tap's own auth client stays out of the page bundle.
                import("@foundry/auth-ui/google-one-tap-prompt").then(({ promptGoogleOneTap }) => promptGoogleOneTap(googleClientId, {
                  onSignedIn: () => {
                    router.replace(destination(), { transitionTypes: ["nav-forward"] });
                    router.refresh();
                  },
                  onRefused: () => setOauthError("signup_disabled"),
                }, publicAuthUrl()))
              }
            />
            {/* requestSignUp: this is the one page that may create an account (see lib/auth). */}
            <GoogleSignInButton
              ui={tiffinAuthUi}
              onSignIn={() =>
                {
                // A staff estimate link's quote survives the Google round trip. The error page stays
                // bare: the auth library appends its own ?error= to it.
                return signIn.social({ provider: "google", requestSignUp: true, callbackURL: destination(), errorCallbackURL: "/subscribe" });
              }
              }
            />
            {oauthError ? <Notice tone={oauthError === "signup_disabled" ? "info" : "error"}>{oauthErrorMessage(oauthError)}</Notice> : null}
            <div className="c-caption flex items-center gap-3 text-muted-foreground" aria-hidden>
              <span className="h-px flex-1 bg-border" />
              or
              <span className="h-px flex-1 bg-border" />
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <Field
            ref={emailRef}
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            value={email}
            readOnly={lockedEmail}
            onChange={(e) => setEmail(e.target.value)}
            error={error?.field === "email" ? error.message : undefined}
            className={lockedEmail ? "bg-muted text-muted-foreground" : undefined}
          />
          {lockedEmail ? (
            <button type="button" onClick={changeEmail} className="c-caption self-start py-1 font-semibold text-primary underline-offset-4 hover:underline">
              Use a different email
            </button>
          ) : null}
          {phase === "email" ? (
            <EmailSuggestions
              value={email}
              onPick={(s) => {
                setEmail(s);
                emailRef.current?.focus();
              }}
            />
          ) : null}
        </div>

        <AnimatePresence initial={false}>
          {isNew && (phase === "name" || phase === "otp") ? (
            <Reveal key="name" motionProps={reveal}>
              <Field
                label="Full name"
                autoComplete="name"
                autoCapitalize="words"
                autoFocus={phase === "name"}
                value={fullName}
                readOnly={phase !== "name"}
                onChange={(e) => setFullName(e.target.value)}
                error={error?.field === "name" ? error.message : undefined}
                className={phase !== "name" ? "bg-muted text-muted-foreground" : undefined}
              />
            </Reveal>
          ) : null}

          {phase === "email" || (isNew && phase === "name") ? (
            <Reveal key="referral" motionProps={reveal}>
              {/* One plain text field: boxes here read as the email code and people waited for one. */}
              <Field
                id="gate-referral"
                label="Referral code (optional)"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={8}
                placeholder="From a friend, like QR7K2M"
                value={referralCode}
                onChange={(e) => setReferralCode(referralCodeInput(e.target.value))}
                error={error?.field === "referral" ? error.message : undefined}
                className="uppercase tracking-[0.08em] placeholder:normal-case placeholder:tracking-normal"
              />
            </Reveal>
          ) : null}

          {phase === "otp" ? (
            <Reveal key="otp" motionProps={reveal}>
              <div className="flex flex-col gap-2">
                <Label htmlFor="gate-code" className="font-semibold">Code sent to {email}</Label>
                <CodeOtp
                  id="gate-code"
                  autoFocus
                  value={code}
                  onChange={(v: string) => setCode(v)}
                  onComplete={(v: string) => void onSubmit(undefined, v)}
                  aria-invalid={error?.field === "code"}
                />
                {error?.field === "code" ? (
                  <p role="alert" className="text-footnote font-medium text-[#be123c] dark:text-[#fda4af]">{error.message}</p>
                ) : (
                  <p className="c-caption">{`It works for ${OTP_TTL_MINUTES} minutes. Not in your inbox? Check your spam folder.`}</p>
                )}
                <ResendCode onResend={resend} className="items-start" />
              </div>
            </Reveal>
          ) : null}

          {phase === "staff" ? (
            <Reveal key="staff" motionProps={reveal}>
              <Notice>
                {email} belongs to TiffinGrab staff. Sign in to the dashboard, or use a personal email to order.
              </Notice>
            </Reveal>
          ) : null}
        </AnimatePresence>

        {error?.field === "form" ? <Notice tone="error">{error.message}</Notice> : null}

        {/* Both phases can create an account: Google on "email", "Send my code" on "name". */}
        {phase === "email" || phase === "name" ? (
          <p className="c-caption text-pretty text-muted-foreground [&_a]:font-semibold [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4">
            <AuthLegal />
          </p>
        ) : null}
      </div>

      {!intro && (phase === "email" || phase === "name") ? (
        // The brand's own line (.agents/docs/tiffin-grab/PRODUCT.md voice), not a customer quote: there are no reviews to cite.
        <figure className="mt-12">
          <blockquote className="text-title-2 leading-[1.25] font-bold tracking-[-0.02em] text-balance">
            &ldquo;A good tiffin should fit your diet, your schedule, and your budget. <em className="c-accent">Not the other way around.</em>&rdquo;
          </blockquote>
          <figcaption className="c-caption mt-3">Home-style meals, cooked in small batches.</figcaption>
        </figure>
      ) : null}

      {/* Same bar as the wizard steps: Back + one primary action, fixed on phones, inline from sm up. */}
      <BottomBar className="sm:sticky sm:mt-8 sm:px-0">
        <Button variant="quiet" size="lg" className="w-28 shrink-0" onClick={back}>
          Back
        </Button>
        {phase === "staff" ? (
          <Button variant="primary" size="lg" className="flex-1" onClick={() => router.push("/login")}>
            Sign in to the dashboard
          </Button>
        ) : (
          <Button type="submit" variant="primary" size="lg" pending={pending} className="flex-1">
            {cta}
          </Button>
        )}
      </BottomBar>
    </form>
  );
}

function Reveal({ children, motionProps }: { children: ReactNode; motionProps: object }) {
  return (
    <m.div layout {...motionProps} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </m.div>
  );
}

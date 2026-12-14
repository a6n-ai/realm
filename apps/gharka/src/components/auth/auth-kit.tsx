import type { AuthButtonProps, AuthFieldProps, AuthUi } from "@foundry/auth-ui";
import { AuthPanel, AuthScreen } from "@foundry/auth-ui";
import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { EyeIcon, EyeOffIcon, HomeIcon, Loader2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import wordmark from "../../assets/icons/wordmark.svg";

const VARIANT = { primary: "default", outline: "outline", quiet: "ghost", danger: "destructive" } as const;

// Vercel auth controls: one height for inputs and buttons, labels read by screen readers only.
const CONTROL = "h-11 w-full text-base";

function KitButton({ variant = "primary", pending, pendingLabel, disabled, type = "button", className, onClick, children }: AuthButtonProps) {
  return (
    <Button type={type} size="lg" variant={VARIANT[variant]} disabled={disabled || pending} onClick={onClick} className={`${CONTROL} gap-2 ${className ?? ""}`}>
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

// Vercel's password reveal: an eye icon button inside the field. Replaces @foundry/auth-ui's text "Show"/"Hide" toggle.
function RevealButton({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  const Icon = shown ? EyeOffIcon : EyeIcon;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? "Hide password" : "Show password"}
      aria-pressed={shown}
      className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}

function KitField({ label, error, trailing: _authUiToggle, id, ref, className, placeholder, ...input }: AuthFieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  const [shown, setShown] = useState(false);
  // auth-ui flips type itself only through its own toggle, which we drop; a field that starts as a password keeps ours.
  const isPassword = input.type === "password" || (_authUiToggle != null && input.type === "text");
  const trailing = isPassword ? <RevealButton shown={shown} onToggle={() => setShown((s) => !s)} /> : null;
  if (isPassword) input = { ...input, type: shown ? "text" : "password" };
  const control = (
    <Input
      id={fieldId}
      ref={ref}
      aria-invalid={!!error}
      aria-describedby={error ? `${fieldId}-error` : undefined}
      placeholder={placeholder ?? (typeof label === "string" ? label : undefined)}
      className={`${CONTROL} px-3 ${trailing ? "pr-12" : ""} ${className ?? ""}`}
      {...input}
    />
  );
  return (
    <div className="grid gap-2">
      <Label htmlFor={fieldId} className="sr-only">
        {label}
      </Label>
      {trailing ? (
        <div className="relative">
          {control}
          {trailing}
        </div>
      ) : (
        control
      )}
      {error ? (
        <p id={`${fieldId}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const appAuthUi: Partial<AuthUi> = { Button: KitButton, Field: KitField };

// Placeholder mark in theme colours until the brand is chosen.
export function AppMark({ className = "size-7" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-md bg-(--brand) font-bold text-(--brand-foreground) text-[0.8em] leading-none ${className}`}
    >
      G
    </span>
  );
}

const AUTH_WEB_LINK = "underline underline-offset-4 decoration-current/40 hover:text-foreground";

/** The website's wordmark. A plain anchor: the public site is another host. */
export function AuthLogo({ href }: { href: string }) {
  return (
    <a href={href} aria-label="Gharka website" className="inline-flex min-h-11 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
      <img src={wordmark} alt="" width={150} height={44} />
    </a>
  );
}

export const AUTH_QUIET_LINK = "text-center text-sm text-muted-foreground transition-colors hover:text-foreground";

// TiffinGrab's sign-in layout in the website's look: bare on phones, a card from `sm`, a way back to the website.
export function AuthCard({ home, title, text, below, children }: { home: string; title: ReactNode; text?: ReactNode; below?: ReactNode; children: ReactNode }) {
  const site = (path: string) => new URL(path, home).href;
  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-background px-6 pt-20 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-foreground md:p-10">
      <nav className="absolute inset-x-0 top-0 flex justify-end p-4 md:p-6">
        <a href={site("/")} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-11 gap-1.5 rounded-full px-4")}>
          <HomeIcon aria-hidden className="size-4" />
          Home
        </a>
      </nav>
      <main className="flex w-full flex-1 flex-col justify-center sm:flex-none">
        <AuthScreen
          className="sm:flex-none [&_[data-slot=button]]:h-12 [&_[data-slot=button]]:rounded-full [&_[data-slot=input]]:h-12 [&_[data-slot=input]]:rounded-2xl"
          footer={
            <>
              By continuing, you agree to our <a href={site("/terms")} className={AUTH_WEB_LINK}>Terms of Service</a> and <a href={site("/privacy")} className={AUTH_WEB_LINK}>Privacy Policy</a>.
            </>
          }
        >
          <AuthPanel art={<AuthLogo href={site("/")} />} title={title} tagline={text}>
            <div className="flex flex-col gap-3">{children}</div>
          </AuthPanel>
        </AuthScreen>
        {below ? <p className="mt-6 text-center text-sm text-pretty text-muted-foreground">{below}</p> : null}
      </main>
    </div>
  );
}

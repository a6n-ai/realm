"use client";

import Link from "@/lib/web/link";
import type { AuthButtonProps, AuthFieldProps, AuthUi } from "@foundry/auth-ui";
import { Button as KitBtn, Field } from "@/components/kit";
import { BrandMark, BrandWordmark } from "@/components/brand-logo";

export const IOS_INPUT = "!h-[52px] !rounded-2xl !border-transparent !bg-foreground/7 !px-4 !text-body !shadow-none tracking-[-0.011em] aria-[invalid=true]:!border-[#be123c]";
function KitButton({ variant = "primary", pending, pendingLabel, disabled, type = "button", className, onClick, children }: AuthButtonProps) {
  return (
    <KitBtn type={type} variant={variant} size="lg" pending={pending} disabled={disabled} onClick={onClick} className={`w-full ${className ?? ""}`}>
      {pending && pendingLabel ? pendingLabel : children}
    </KitBtn>
  );
}

function KitField({ label, error, trailing, id, ref, className, ...input }: AuthFieldProps) {
  if (!trailing) return <Field id={id} ref={ref} label={label} error={error} className={className} {...input} />;
  return (
    <div className="relative">
      <Field id={id} ref={ref} label={label} error={error} className={`pr-12 ${className ?? ""}`} {...input} />
      <div className="absolute right-0 top-[calc(theme(spacing.6)+2px)]">{trailing}</div>
    </div>
  );
}

export const tiffinAuthUi: Partial<AuthUi> = { Button: KitButton, Field: KitField };

export function AuthLogo() {
  return (
    <Link href="/" aria-label="TiffinGrab home" style={{ ["--brand" as string]: "#C2580B" }} className="group flex items-center gap-2.5 rounded-xl transition-transform duration-300 ease-soft active:scale-[0.98] hover:-translate-y-0.5">
      <BrandMark className="size-12 transition-transform duration-500 ease-spring group-hover:-rotate-8" />
      <BrandWordmark className="text-title-1" />
    </Link>
  );
}

export function AuthLegal() {
  return (
    <>
      By continuing, you agree to our <Link href="/terms" className="inline-flex min-h-6 items-center underline underline-offset-4 decoration-current/40 transition-[text-decoration-color,color] duration-200 hover:decoration-current hover:text-foreground">Terms of Service</Link> and <Link href="/privacy" className="inline-flex min-h-6 items-center underline underline-offset-4 decoration-current/40 transition-[text-decoration-color,color] duration-200 hover:decoration-current hover:text-foreground">Privacy Policy</Link>.
    </>
  );
}

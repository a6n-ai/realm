import { PLAN_TYPES, type PlanType } from "@/db/schema/enums";
import { consentCookieDomain } from "@/lib/consent";
import { isProduction } from "@/lib/runtime/env";

// Which template (Indian or Health) the visitor is browsing. Readable by the client on purpose (the header switch
// reads state from the server, but the wizard and Server Actions share it), so not httpOnly. Dependency-free: the proxy imports it.
export const MODE_COOKIE = "tg_mode";
export const MODE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The mode in a cookie or ?mode= value, or null for anything outside PLAN_TYPES. */
export function parseMode(raw: string | null | undefined): PlanType | null {
  return PLAN_TYPES.find((t) => t === raw) ?? null;
}

/** On the registrable domain so health. and app. share one choice; host-only on localhost and shared suffixes. */
export function modeCookieOptions(hostname: string) {
  const domain = consentCookieDomain(hostname);
  return {
    httpOnly: false,
    sameSite: "lax" as const,
    path: "/",
    maxAge: MODE_COOKIE_MAX_AGE,
    secure: isProduction(),
    ...(domain ? { domain } : {}),
  };
}

/** The one writer: the proxy (on ?mode=) and the setMode Server Action both set the cookie through it. */
export function setModeCookie(jar: { set(name: string, value: string, options: ReturnType<typeof modeCookieOptions>): unknown }, mode: PlanType, hostname: string): void {
  jar.set(MODE_COOKIE, mode, modeCookieOptions(hostname));
}

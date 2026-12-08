import { SESSION_COOKIES, SESSION_HINT_COOKIE } from "./cookie-prefix";
import { cookieDomain, isProduction } from "@/lib/runtime/env";

const MAX_AGE_S = 30 * 24 * 60 * 60; // same as the session (lib/auth/index.ts SESSION_MAX_AGE_S)

/** Sets or clears the hint only when it disagrees with the session cookie, so a steady visitor's
 *  responses carry no Set-Cookie (which would keep them out of any shared cache). Presence only,
 *  like Better Auth's getSessionCookie: an expired cookie still hints, costing one get-session. */
export function syncSessionHint(
  cookies: { get(name: string): string | undefined; has(name: string): boolean },
  jar: { set(name: string, value: string, options: object): unknown },
): void {
  const hasSession = SESSION_COOKIES.some((name) => cookies.has(name));
  const hinted = cookies.get(SESSION_HINT_COOKIE) === "1";
  if (hasSession === hinted) return;
  const domain = cookieDomain();
  jar.set(SESSION_HINT_COOKIE, hasSession ? "1" : "", {
    path: "/",
    sameSite: "lax",
    secure: isProduction(),
    maxAge: hasSession ? MAX_AGE_S : 0,
    ...(domain ? { domain } : {}),
  });
}

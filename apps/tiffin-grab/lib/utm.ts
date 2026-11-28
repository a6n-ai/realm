import { consentCookieDomain } from "@/lib/consent";

// Last-touch ad tags (owner decision D3): the newest tagged click wins, for 7 days, and only once the visitor
// has accepted analytics. Dependency-free: the consent banner (client), the proxy and checkout all import it.
export const UTM_COOKIE = "tg_utm";
export const UTM_MAX_AGE = 7 * 24 * 60 * 60;
const KEYS = ["source", "medium", "campaign", "content", "term"] as const;
const MAX_LEN = 100;

export type Utm = Partial<Record<(typeof KEYS)[number], string>>;

const clean = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, MAX_LEN) : "");

/** The utm_* values in a query string, or null when the click carries none. */
export function utmFromSearch(search: string | URLSearchParams): Utm | null {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const out: Utm = {};
  for (const k of KEYS) {
    const v = clean(params.get(`utm_${k}`));
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** The cookie's value, or null when missing or not what we wrote. Takes the raw or the already-decoded value. */
export function parseUtm(raw: string | null | undefined): Utm | null {
  if (!raw) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    try {
      obj = JSON.parse(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const out: Utm = {};
  for (const k of KEYS) {
    const v = clean((obj as Record<string, unknown>)[k]);
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

export const serializeUtm = (u: Utm) => JSON.stringify(u);

/** Cookie attributes for both writers (browser string and proxy). */
export function utmCookieOptions(hostname: string, secure: boolean) {
  const domain = consentCookieDomain(hostname);
  return { httpOnly: false, sameSite: "lax" as const, path: "/", maxAge: UTM_MAX_AGE, secure, ...(domain ? { domain } : {}) };
}

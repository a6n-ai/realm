// Not "better-auth": on 2026-09-28 the session cookie moved from host-only to Domain=tiffingrab.ca, and browsers
// sending both looped back to /login. A new name makes old cookies inert.
export const AUTH_COOKIE_PREFIX = "tiffingrab";

// `__Secure-` is added when cookies are secure (production).
export const SESSION_COOKIES = [
  `${AUTH_COOKIE_PREFIX}.session_token`,
  `__Secure-${AUTH_COOKIE_PREFIX}.session_token`,
];

// JS-readable "a session cookie exists" flag (lib/auth/session-hint.ts), since the session cookie is httpOnly. Display
// only: picks "Sign in" vs the account link, never grants anything.
export const SESSION_HINT_COOKIE = "tg_signed_in";

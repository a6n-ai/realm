// /api is private by default: the front door 401s a request with no session cookie unless its path is under one of
// these prefixes. It only checks that a cookie exists,
// so a listed route authenticates itself (or is harmless) and every other route still calls its own guard
// (lib/routing/__tests__/api-auth.test.ts).
// /api/auth: Better Auth. /api/cron: CRON_SECRET bearer. /api/webhooks: SNS signature. /api/unsubscribe: HMAC token;
// Gmail/Yahoo POST it with no cookie (one-click).
// /api/receipts: the email queue fetches the PDF with no cookie (signed link, or session owner/staff). /api/refer-card:
// link-preview crawlers.
// /api/map: our own R2 tiles, shown on signed-out pages. /api/analytics: GA bootstrap on every page. /api/public:
// read-only JSON of what public pages show.
export const PUBLIC_API = [
  "/api/auth",
  "/api/captcha",
  "/api/cron",
  "/api/webhooks",
  "/api/unsubscribe",
  // Signed review-request link; the HMAC token is the auth (see the route).
  "/api/review-nudge/unsubscribe",
  "/api/receipts",
  "/api/refer-card",
  "/api/analytics",
  "/api/meta/events",
  "/api/health",
  "/api/public",
  "/api/map",
  // Relay's audience pull over the RELAY_AUDIENCE binding; self-auths with the CRON_SECRET bearer.
  "/api/relay/audience",
];

export const isPublicApi = (pathname: string): boolean => PUBLIC_API.some((p) => pathname === p || pathname.startsWith(`${p}/`));

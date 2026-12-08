// Next's redirects() and Link headers, also read by the TanStack front door, which has no next.config. A source is a
// plain path with at most one `:id` segment.
export const REDIRECTS: { source: string; destination: string; permanent: boolean }[] = [
  ...["profile", "security", "address", "dietary", "notifications", "contact"].map((s) => ({ source: `/me/${s}`, destination: `/me/account?section=${s}`, permanent: true })),
  // Delivery notes moved onto each saved address.
  { source: "/me/delivery-notes", destination: "/me/account?section=address", permanent: true },
  { source: "/me/usage", destination: "/me/wallet", permanent: true },
  // The dishes page moved from /menu/weekly to /menu (meal sizes folded into /pricing). Exact match:
  // the PDF at /menu/weekly/pdf keeps its path.
  { source: "/menu/weekly", destination: "/menu", permanent: true },
  // Plans folded into Pricing: each diet card there carries its description, rates and "Start with this plan".
  { source: "/plans", destination: "/pricing", permanent: true },
  // A config redirect, not a page: nothing to prerender, so the build never waits on it.
  { source: "/trial", destination: "/me/trial", permanent: false },
  // The old WordPress site's legal URLs, still linked from emails and search results.
  { source: "/terms-and-conditions", destination: "/terms", permanent: true },
  { source: "/privacy-policy", destination: "/privacy", permanent: true },
  { source: "/dashboard/settings/lead-assignment", destination: "/dashboard/settings/owner-assignment", permanent: true },
  // Holidays moved under Settings (admin-only).
  { source: "/dashboard/holidays", destination: "/dashboard/settings/holidays", permanent: true },
  { source: "/dashboard/holidays/:id", destination: "/dashboard/settings/holidays/:id", permanent: true },
  // Section roots open their first tab.
  { source: "/dashboard/wallet", destination: "/dashboard/wallet/ledger", permanent: false },
  { source: "/dashboard/discounts", destination: "/dashboard/discounts/logs", permanent: false },
  { source: "/dashboard/account", destination: "/dashboard/account/profile", permanent: false },
  // Older admin URLs that moved.
  { source: "/dashboard/wallet/coin-rate", destination: "/dashboard/wallet/settings", permanent: true },
  { source: "/dashboard/wallet/payouts", destination: "/dashboard/wallet/give", permanent: true },
  { source: "/dashboard/wallet/groups", destination: "/dashboard/customer-groups", permanent: true },
  { source: "/dashboard/wallet/groups/:id", destination: "/dashboard/customer-groups/:id", permanent: true },
  { source: "/dashboard/users", destination: "/dashboard/organization/members", permanent: true },
  { source: "/dashboard/users/:id", destination: "/dashboard/organization/members/:id", permanent: true },
  { source: "/dashboard/analytics/renewals", destination: "/dashboard/renewals", permanent: true },
  { source: "/dashboard/notifications/events", destination: "/dashboard/settings/email-tracking", permanent: true },
  { source: "/dashboard/dispatch/stale", destination: "/dashboard/dispatch?view=cleanup", permanent: true },
  { source: "/dashboard/dispatch/completions", destination: "/dashboard/dispatch?view=done", permanent: true },
  // Customer support moved out of the CRM shell to /me.
  { source: "/dashboard/support", destination: "/me/support", permanent: true },
  { source: "/dashboard/support/new", destination: "/me/support/new", permanent: true },
  { source: "/dashboard/support/:id", destination: "/me/support/:id", permanent: true },
];

// Agent discovery (RFC 8288): the site described for machines, and pages as markdown (proxy.ts serves
// it on Accept: text/markdown). The public JSON API is advertised through the api-catalog relation (RFC 9727).
// Cloudflare Early Hints replays only preload/preconnect entries as a 103, so the home hero poster
// (fixed URL, unlike hashed /_next assets) starts downloading before the Worker answers.
const heroHints = '</landing/stock/hero-poster-mobile.webp>; rel="preload"; as="image"; type="image/webp"; media="(max-width: 767px)", </landing/stock/hero-poster.webp>; rel="preload"; as="image"; type="image/webp"; media="(min-width: 768px)"';

export const LINK_HEADERS: Record<string, string> = {
  "/": `</llms.txt>; rel="describedby"; type="text/plain", </pricing.md>; rel="describedby"; type="text/markdown", </>; rel="alternate"; type="text/markdown", </.well-known/api-catalog>; rel="api-catalog", ${heroHints}`,
  ...Object.fromEntries(["/pricing", "/faq", "/locations"].map((path) => [path, `<${path}>; rel="alternate"; type="text/markdown"`])),
};

const PATTERNS = REDIRECTS.map((r) => ({ ...r, pattern: new RegExp(`^${r.source.replace(":id", "([^/]+)")}$`, "i") }));

/** Where redirects() sends this address, or null. The visitor's query goes along; the destination's own keys win. */
export function oldAddress(url: URL): { status: 308 | 307; location: string } | null {
  for (const { pattern, destination, permanent } of PATTERNS) {
    const match = pattern.exec(url.pathname);
    if (!match) continue;
    const target = new URL(destination.replace(":id", () => match[1] ?? ""), url);
    const query = new URLSearchParams(url.search);
    for (const [key, value] of target.searchParams) query.set(key, value);
    const search = query.toString();
    return { status: permanent ? 308 : 307, location: search ? `${target.pathname}?${search}` : target.pathname };
  }
  return null;
}

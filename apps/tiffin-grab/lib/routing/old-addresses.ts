// Next's redirects() and Link headers, also read by the TanStack front door, which has no next.config. A source is a
// plain path with at most one `:id` segment.
export const REDIRECTS: { source: string; destination: string; permanent: boolean }[] = [
  ...["profile", "security", "address", "dietary", "notifications", "contact"].map((s) => ({ source: `/me/${s}`, destination: `/me/account?section=${s}`, permanent: true })),
  { source: "/me/delivery-notes", destination: "/me/account?section=address", permanent: true },
  { source: "/me/usage", destination: "/me/wallet", permanent: true },
  // Exact match: the PDF at /menu/weekly/pdf keeps its path.
  { source: "/menu/weekly", destination: "/menu", permanent: true },
  { source: "/plans", destination: "/pricing", permanent: true },
  // A config redirect, not a page: nothing to prerender, so the build never waits on it.
  { source: "/trial", destination: "/me/trial", permanent: false },
  // The old WordPress site's legal URLs, still linked from emails and search results.
  { source: "/terms-and-conditions", destination: "/terms", permanent: true },
  { source: "/privacy-policy", destination: "/privacy", permanent: true },
  { source: "/dashboard/settings/lead-assignment", destination: "/dashboard/settings/owner-assignment", permanent: true },
  { source: "/dashboard/holidays", destination: "/dashboard/settings/holidays", permanent: true },
  { source: "/dashboard/holidays/:id", destination: "/dashboard/settings/holidays/:id", permanent: true },
  { source: "/dashboard/wallet", destination: "/dashboard/wallet/ledger", permanent: false },
  { source: "/dashboard/discounts", destination: "/dashboard/discounts/logs", permanent: false },
  { source: "/dashboard/account", destination: "/dashboard/account/profile", permanent: false },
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
  { source: "/dashboard/support", destination: "/me/support", permanent: true },
  { source: "/dashboard/support/new", destination: "/me/support/new", permanent: true },
  { source: "/dashboard/support/:id", destination: "/me/support/:id", permanent: true },
];

// Agent discovery (RFC 8288): the site for machines, pages as markdown (Accept: text/markdown), and the public JSON API
// via the api-catalog relation (RFC 9727).
// Cloudflare Early Hints replays only preload/preconnect as a 103, so the fixed-URL hero poster starts downloading
// before the Worker answers.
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

import { appUrlOr, DEFAULT_ORIGIN } from "@/lib/runtime/env";
import publicPages from "./public-pages.json";
import healthPages from "./health-pages.json";
import { PLAN_TYPES, type PlanType } from "@/db/schema/enums";
import { TEMPLATES } from "@/lib/catalog/templates";
// Paths the public apex (tiffingrab.ca) answers itself. Paths in APP_ROOTS 308 to app.; every other path is a 404 on the apex.
// Shared by the proxy (which redirects) and the cross-host splash (which must know a tap
// will leave the host before the redirect happens). Client-safe: no server imports.
const APEX_PUBLIC_EXACT = new Set([
  ...publicPages,
  "/plans", "/terms-and-conditions", "/terms-and-conditions/", "/privacy-policy",
  "/privacy-policy/", "/refund-policy/", "/delivery-policy/", "/legal/", "/favicon.ico", "/opengraph-image.png",
  "/twitter-image.png", "/robots.txt", "/sitemap.xml", "/llms.txt", "/pricing.md", "/.well-known/api-catalog",
  "/.well-known/mcp/server-card.json", "/.well-known/ai-catalog.json", "/.well-known/poppy.json",
  // The landing header asks this on every apex view; a 302 to app. cost a cross-origin hop.
  // The session cookie spans both hosts (AUTH_COOKIE_DOMAIN), so the apex answers it directly.
  "/api/auth/get-session",
]);
const APEX_PUBLIC_PREFIX = ["/menu/", "/locations/", "/pricing/", "/refer/", "/r/", "/_next/", "/_serverfn/", "/api/files/", "/api/analytics", "/api/public/", "/api/map/", "/.well-known/agent-skills/", "/uploads/", "/landing/", "/vendor/", "/brand/"];
// First path segments the app host really serves: its own route folders under app/ (the (auth),
// (customer), (dashboard) and (public) groups, minus anything the apex answers) plus /api. This is the
// one list: the proxy (apex redirect, org resolution) and the cross-area link guard both read it, so
// when you add a top-level folder to those groups, add its segment here and nowhere else.
// NO_ORG_ROOTS never carry a URL-segment clientCode, so the proxy skips org resolution for them;
// ORG_ROOTS are public app pages that still resolve the visitor's org.
const NO_ORG_ROOTS = [
  "api", "dashboard", "me", "login", "signup", "lock", "verify-email", "forgot-password", "set-password", "magic-link", "resubscribe",
];
const ORG_ROOTS = ["accept-invitation", "unsubscribe", "subscribe", "checkout", "activate", "q", "r", "trial"];
const APP_ROOTS = new Set([...NO_ORG_ROOTS, ...ORG_ROOTS]);
const rootOf = (pathname: string) => pathname.split("/")[1] ?? "";
const APEX_SVG = /^\/[^/]*\.svg$/;

/** Origin search engines should index the public pages under: the apex (tiffingrab.ca), derived
 *  from BETTER_AUTH_URL the same way the proxy's front door does. Hosts without "app." (localhost,
 *  previews) keep their own origin. */
export function publicOrigin(): string {
  const app = new URL(appUrlOr(DEFAULT_ORIGIN));
  return app.hostname.startsWith("app.") ? `${app.protocol}//${app.host.slice(4)}` : app.origin;
}

/** Origin of the HealthGrab site (health.<apex>), derived like publicOrigin. Hosts without "app." keep their own origin. */
export function healthOrigin(): string {
  const app = new URL(appUrlOr(DEFAULT_ORIGIN));
  return app.hostname.startsWith("app.") ? `${app.protocol}//health.${app.host.slice(4)}` : app.origin;
}

/** The template a public host serves: health.* is Health, every other host is Indian. */
export function planTypeForHost(host: string | null | undefined): PlanType {
  const name = host?.toLowerCase();
  return PLAN_TYPES.find((t) => TEMPLATES[t].hostPrefix && name?.startsWith(`${TEMPLATES[t].hostPrefix}.`)) ?? "tiffin";
}

/** The four pages health.<apex> answers itself, rewritten to the /site/<org>/health tree. */
export const HEALTH_PAGES: ReadonlySet<string> = new Set(healthPages);
const APEX_PAGES = new Set([...publicPages, "/plans"]);

/** One meal size's own page, /pricing/<key>: what its Merchant Center listing links to. Never in
 *  public-pages.json: the list of sizes comes from the catalog, so it is not edge cached. */
export const SIZE_PAGE = /^\/pricing\/[^/]+$/;
export const sizeAnchor = (key: string) => `size-${key}`;
export const sizePath = (key: string) => `/pricing/${encodeURIComponent(key)}`;
const isApexPage = (p: string) => APEX_PAGES.has(p) || SIZE_PAGE.test(p);

/** Paths health.<apex> serves: its four pages, plus the apex's assets and APIs but none of the apex's other pages. */
export function healthServes(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return HEALTH_PAGES.has(p) || (apexServes(p) && !isApexPage(p));
}

/** An apex page health.<apex> does not serve (/about, /terms, ...): the shared shell links it, so health. 308s it to the apex. */
export function apexOnlyPage(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return isApexPage(p) && !HEALTH_PAGES.has(p);
}

/** A retired delivery-area page, /locations/<slug>: the proxy sends it to its row on /locations. */
export const AREA_PAGE = /^\/locations\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Prefixes are lower case: /_serverfn/ is TanStack Start's /_serverFn, its public pages' data calls.
export function apexServes(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return APEX_PUBLIC_EXACT.has(p) || APEX_PUBLIC_PREFIX.some((x) => p.startsWith(x)) || APEX_SVG.test(p);
}

/** A path that lives on app.: the apex 308s it there. Case-sensitive, as the app's routes are. */
export function appServes(pathname: string): boolean {
  return APP_ROOTS.has(rootOf(pathname));
}

/** Proxy: this path never has a client-code segment, so org resolution is skipped. */
export function skipsOrgResolution(pathname: string): boolean {
  return NO_ORG_ROOTS.includes(rootOf(pathname));
}

/** A page in the app Tailwind build (public pages are the other build); /api is neither. */
export function isAppPath(pathname: string): boolean {
  const root = rootOf(pathname);
  return root !== "api" && APP_ROOTS.has(root);
}

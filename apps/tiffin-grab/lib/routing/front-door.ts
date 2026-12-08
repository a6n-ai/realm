import { SESSION_COOKIES } from "@/lib/auth/cookie-prefix";
import { syncSessionHint } from "@/lib/auth/session-hint";
import { MD_PAGES, wantsMarkdown } from "@/lib/landing/markdown-negotiation";
import { CONSENT_COOKIE, parseConsent } from "@/lib/consent";
import { MODE_COOKIE, parseMode, setModeCookie } from "@/lib/mode/cookie";
import { normalizeReferralCode, parseReferralCode, setReferralCookie } from "@/lib/referrals/cookie";
import { appUrlOr, corsOrigins, isProduction } from "@/lib/runtime/env";
import { UTM_COOKIE, serializeUtm, utmCookieOptions, utmFromSearch } from "@/lib/utm";
import { AREA_PAGE, HEALTH_PAGES, apexOnlyPage, apexServes, appServes, healthServes, skipsOrgResolution, SIZE_PAGE } from "./apex";
import probePath from "./probe-path.json";
import { isPublicApi } from "./public-api";
import publicPages from "./public-pages.json";

export type OrgSnapshot = { byCode: Map<string, string>; defaultId: string | null };
export type CookieSet = { name: string; value: string; options: Record<string, unknown> };
export type FrontDoorInput = {
  method: string;
  /** The URL as the visitor sees it. */
  url: URL;
  /** Incoming headers; never mutated. */
  headers: Headers;
  cookies: { get(name: string): string | undefined; has(name: string): boolean };
  orgs: () => Promise<OrgSnapshot>;
};
export type FrontDoorDecision = { setCookies: CookieSet[] } & (
  | { kind: "respond"; status: number; headers: Record<string, string>; body: string | null }
  | { kind: "redirect"; location: string; status: 307 | 308; headers: Record<string, string> }
  | { kind: "rewrite"; to: string; status?: number; requestHeaders: Headers; headers: Record<string, string> }
  | { kind: "next"; requestHeaders: Headers; headers: Record<string, string> }
);
type Route = DistributiveOmit<FrontDoorDecision, "setCookies">;
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

// The organization table is a handful of rows, but every public request did up to 3 sequential lookups before
// routing. ponytail: a snapshot per process/isolate, so a new or renamed org shows up within `ttlMs`. Only the
// plain-data snapshot is shared: an in-flight query promise must not be, because Workers reject I/O started by
// another request.
export function cachedOrgs(load: () => Promise<OrgSnapshot>, ttlMs: number): () => Promise<OrgSnapshot> {
  let snap: (OrgSnapshot & { at: number }) | null = null;
  return async () => {
    if (snap && Date.now() - snap.at < ttlMs) return snap;
    snap = { ...(await load()), at: Date.now() };
    return snap;
  };
}

// Vuln scanners (.env, .git, next.config, IDE mcp files, ...): 404 before org resolution or the framework.
// The pattern lives in probe-path.json, which cloudflare/worker.js also imports.
const PROBE_PATH = new RegExp(probePath.source, probePath.flags);
const SITE_PAGES = new Set([...publicPages, "/menu/weekly", "/plans"]);
const STATIC_PATH = /^\/(?:_next\/(?:static|image)\/|favicon\.ico$|sitemap\.xml$|robots\.txt$)|\.(?:svg|json|png|ico|jpg|jpeg|webp|woff|woff2|txt|xml)$/;

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = (corsOrigins() ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "content-type,authorization",
    "Access-Control-Max-Age": "86400",
  };
}

// A referral friend page, /refer/<code>: personalised, so never in public-pages.json (edge cache). Any one segment
// goes through: the page falls back to the general refer content for a mistyped code.
function friendCode(pathname: string): string {
  const m = /^\/refer\/([^/]+)$/.exec(pathname);
  return m ? normalizeReferralCode(m[1]!).replace(/[^A-Z0-9]/g, "") : "";
}

// The Host header, not the URL: next dev builds its URL from its own base (always localhost).
const hostOf = (headers: Headers, url: URL) => (headers.get("host") ?? url.host).split(":")[0]!.toLowerCase();

function withCookie(h: Headers, name: string, value: string): void {
  const rest = (h.get("cookie") ?? "").split(/;\s*/).filter((c) => c && !c.startsWith(`${name}=`));
  h.set("cookie", [...rest, `${name}=${value}`].join("; "));
}

const redirect = (location: string, status: 307 | 308 = 307): Route => ({ kind: "redirect", location, status, headers: {} }) as Route;
const respond = (status: number, body: string | null = null, headers: Record<string, string> = {}): Route => ({ kind: "respond", status, body, headers }) as Route;
const notFoundPage = (headers: Headers): Route => ({ kind: "rewrite", to: "/__apex-not-found", status: 404, requestHeaders: headers, headers: {} }) as Route;

// The apex, www and health rules, in the app itself, with Cloudflare in front. The app host comes from BETTER_AUTH_URL;
// the apex is that host without "app.". Any other config (localhost, previews) leaves this inert.
function hostDoor(input: FrontDoorInput, headers: Headers): Route | null {
  const appHost = new URL(appUrlOr("http://localhost")).hostname;
  if (!appHost.startsWith("app.")) return null;
  const apex = appHost.slice(4);
  const { pathname, search } = input.url;
  const hostname = hostOf(input.headers, input.url);
  if (hostname === `www.${apex}`) return redirect(`https://${apex}${pathname}${search}`, 308);
  if (hostname === `health.${apex}`) {
    if (healthServes(pathname)) return null;
    // Built from the configured apex, never the request Host.
    if (apexOnlyPage(pathname)) return redirect(`https://${apex}${pathname}${search}`, 308);
    // Only app paths hop to app.; assets, /_next and auth APIs never get here (healthServes lets them through).
    if (appServes(pathname)) {
      const to = new URL(`https://${appHost}${pathname}${search}`);
      to.searchParams.set("mode", "healthy");
      return redirect(to.toString(), 308);
    }
    return notFoundPage(headers);
  }
  if (hostname !== apex) return null;
  if (apexServes(pathname)) return null;
  if (appServes(pathname)) return redirect(`https://${appHost}${pathname}${search}`, 308);
  // An address no route matches renders app/not-found.tsx with a 404. Never add a route by this name.
  return notFoundPage(headers);
}

export async function frontDoor(input: FrontDoorInput): Promise<FrontDoorDecision> {
  const { url } = input;
  const { pathname } = url;
  // Never trust an incoming x-realm-org-id: only this function sets it.
  const headers = new Headers(input.headers);
  headers.delete("x-realm-org-id");
  const early = (r: Route): FrontDoorDecision => ({ ...r, setCookies: [] }) as FrontDoorDecision;

  // Cheap rejects before the host redirects and the org lookup: scanners were a large share of Worker invocations.
  if (PROBE_PATH.test(pathname)) return early(respond(404));
  const door = hostDoor(input, headers);
  if (door) return early(door);
  // /site/<org>/... is reachable only through the rewrite below.
  if (/^\/site(?:\/|$)/i.test(pathname)) return early(respond(404));
  // An agent asking for markdown gets the page as markdown built from live data.
  if (input.method === "GET" && MD_PAGES.has(pathname) && !hostOf(input.headers, url).startsWith("health.") && wantsMarkdown(input.headers.get("accept"))) {
    headers.set("x-md-path", pathname);
    return early({ kind: "rewrite", to: "/agents-md", requestHeaders: headers, headers: {} } as Route);
  }
  if (STATIC_PATH.test(pathname)) return early({ kind: "next", requestHeaders: headers, headers: {} } as Route);

  const mode = parseMode(url.searchParams.get("mode"));
  // Forward the cookie on this request too, so the first render (before the browser has the Set-Cookie) resolves the same mode.
  if (mode) withCookie(headers, MODE_COOKIE, mode);
  const res = await route(input, headers);

  const setCookies: CookieSet[] = [];
  const jar = { set: (name: string, value: string, options: object) => void setCookies.push({ name, value, options: options as Record<string, unknown> }) };
  syncSessionHint(input.cookies, jar);
  // A share link: remember the code until the friend signs in. Or the friend page itself, whose links carry no ?ref=.
  const ref = parseReferralCode(url.searchParams.get("ref") ?? friendCode(pathname));
  if (ref) setReferralCookie(jar, ref);
  // A switch or a hop from health.: only sets the cookie; resolveMode decides what it means per route.
  if (mode) setModeCookie(jar, mode, hostOf(input.headers, url));
  // Last-touch ad tags, saved only for a visitor who already accepted analytics.
  if (input.method === "GET") {
    const utm = utmFromSearch(url.searchParams);
    if (utm && parseConsent(input.cookies.get(CONSENT_COOKIE))?.analytics) {
      jar.set(UTM_COOKIE, serializeUtm(utm), utmCookieOptions(hostOf(input.headers, url), isProduction()));
    }
  }
  return { ...res, setCookies } as FrontDoorDecision;
}

async function route(input: FrontDoorInput, headers: Headers): Promise<Route> {
  const { url } = input;
  const { pathname } = url;
  const hasSession = SESSION_COOKIES.some((name) => input.cookies.has(name));
  // The route the layouts hand to resolveMode (a layout cannot see the path): never trust an incoming one.
  headers.set("x-route", pathname);

  const onApi = pathname.startsWith("/api");
  let resolvedOrgId: string | undefined;
  if (!skipsOrgResolution(pathname)) {
    const segment = pathname.split("/")[1] || null;
    const { byCode, defaultId } = await input.orgs();
    // A visitor-picked franchise is a plain `franchise` cookie holding clientCode, readable and settable from the
    // client, unlike x-realm-org-id.
    const pickedCode = input.cookies.get("franchise") ?? null;
    resolvedOrgId = (segment ? byCode.get(segment) : undefined) ?? (pickedCode ? byCode.get(pickedCode) : undefined) ?? defaultId ?? undefined;
    if (!resolvedOrgId && pathname !== "/locations") return redirect(new URL("/locations", url).toString());
  }
  if (resolvedOrgId) headers.set("x-realm-org-id", resolvedOrgId);
  const next = (extra: Record<string, string> = {}): Route => ({ kind: "next", requestHeaders: headers, headers: extra }) as Route;
  const rewrite = (to: string): Route => ({ kind: "rewrite", to, requestHeaders: headers, headers: {} }) as Route;

  // Every method: server actions POST to the page URL, which exists only under /site/<org>.
  // Area pages were folded into /locations: keep their indexed URLs alive as anchors on it.
  if (AREA_PAGE.test(pathname)) return redirect(new URL(`/locations#${pathname.slice("/locations/".length)}`, url).toString(), 308);
  const friend = friendCode(pathname);
  const friendPath = friend ? `/refer/${friend}` : null;
  // health.<apex> serves its own pages from the /site/<org>/health tree; hostDoor has already 404'd the rest.
  if (hostOf(input.headers, url).startsWith("health.") && HEALTH_PAGES.has(pathname)) {
    return rewrite(`/site/${resolvedOrgId ?? "brand"}/health${pathname === "/" ? "" : pathname}`);
  }
  if (SITE_PAGES.has(pathname) || friendPath || SIZE_PAGE.test(pathname)) return rewrite(`/site/${resolvedOrgId ?? "brand"}${pathname === "/" ? "" : friendPath ?? pathname}`);

  // The public API answers its own CORS (any origin, no credentials) and its own preflight.
  if (onApi && (pathname.startsWith("/api/public/") || pathname.startsWith("/api/map/"))) return next();
  if (onApi) {
    const cors = corsHeaders(input.headers.get("origin"));
    // Preflight carries no cookies: answer before the session gate.
    if (input.method === "OPTIONS") return respond(204, null, cors);
    // Which prefixes skip this gate, and why, lives in public-api.ts.
    if (!isPublicApi(pathname) && !hasSession) {
      const body = { type: "about:blank", title: "Unauthorized", status: 401, detail: "Authentication required" };
      return respond(401, JSON.stringify(body), { "content-type": "application/problem+json", ...cors });
    }
    return next(cors);
  }

  // /me (customer) shares this presence-only gate with /dashboard; the role split is decided by the (customer)
  // layout. Segment-boundary match, not a bare prefix: "/me".startsWith would also catch "/menu".
  const onGuarded = ["/dashboard", "/me", "/activate"].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (onGuarded && !hasSession) {
    const loginUrl = new URL("/login", url.origin);
    // Keep ?month=&sub= so post-login lands back on the same calendar month.
    loginUrl.searchParams.set("callbackUrl", `${pathname}${url.search}`);
    return redirect(loginUrl.toString());
  }
  // Protected pages must never sit in the browser's bfcache: no-store makes Back re-request and hit the gate.
  return next(onGuarded ? { "Cache-Control": "no-store, must-revalidate" } : {});
}

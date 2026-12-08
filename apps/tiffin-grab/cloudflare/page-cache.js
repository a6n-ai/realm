// Edge cache for the apex public pages. A zone Cache Rule cannot do this: Workers run before the
// Cloudflare cache, so rules only touch the Worker's own subrequests, never its response. Same
// eligibility the old rule had (scripts/cloudflare-cache.mjs): plain GETs of public-pages.json, no
// query (?ref= sets a cookie, _rsc is router data), no franchise cookie, no Next router headers
// (router data shares the page URL, and the key ignores headers). Deploy's purge-by-URL clears these.
import publicPages from "../lib/routing/public-pages.json";
import healthPages from "../lib/routing/health-pages.json";
import { SESSION_COOKIES, SESSION_HINT_COOKIE } from "../lib/auth/cookie-prefix.ts";

const HOST = "tiffingrab.ca";
// health.<apex> caches its own four paths; the host is part of the cache key, so a Health page and an Indian page never share an entry.
const HEALTH_HOST = `health.${HOST}`;
const PAGES = new Set(publicPages);
const PAGES_BY_HOST = new Map([[HOST, PAGES], [HEALTH_HOST, new Set(healthPages)]]);
const ROUTER_HEADERS = ["rsc", "next-router-prefetch", "next-router-state-tree", "next-url"];
// Matches next.config.ts s-maxage. Cache API ignores s-maxage, so the stored copy carries max-age.
const EDGE_TTL_S = 60;
// With a purge token, site edits purge the pages (lib/landing/edge-purge.ts), so they can stay an hour.
const PAGE_TTL_S = 3600;
const ORIGIN_CC = "x-origin-cache-control";

// The public API and the discovery documents read no cookies and no headers, so one copy serves everyone.
// The query stays in the key (/delivery/check?postal=...).
const PUBLIC_DATA = /^\/(?:api\/public\/v1\/|\.well-known\/)/;
// llms.txt and pricing.md render per request (they read the catalog); they already promise a five-minute edge copy.
const AGENT_DOCS = /^\/(?:llms\.txt|pricing\.md)$/;
const DOC_TTL_S = 300;
// Map files from our bucket are the same for everyone on every host. Tiles, fonts and icons change only when
// the map is rebuilt; the style changes with a deploy, so it stays short.
const MAP_FILES = /^\/api\/map\//;
const MAP_TTL_S = 86400;

/** Seconds to keep this response. The public API keys on its query, which purge-by-URL can't list, so it stays short. */
export function edgeTtl(request, env) {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/map/style" || AGENT_DOCS.test(pathname)) return DOC_TTL_S;
  if (MAP_FILES.test(pathname)) return MAP_TTL_S;
  return env?.CF_CACHE_PURGE_TOKEN && !PUBLIC_DATA.test(new URL(request.url).pathname) ? PAGE_TTL_S : EDGE_TTL_S;
}

export function isCacheablePage(request) {
  if (request.method !== "GET") return false;
  const { host, pathname, search } = new URL(request.url);
  // No query: MapLibre never sends one, and each would be a new cache entry.
  if (MAP_FILES.test(pathname)) return search === "";
  if (host === HOST && (PUBLIC_DATA.test(pathname) || AGENT_DOCS.test(pathname))) return true;
  // The key ignores headers, so an agent's markdown request (proxy.ts serves it) must not share the page's HTML.
  if (/text\/markdown/i.test(request.headers.get("accept") ?? "")) return false;
  const url = new URL(request.url);
  if (url.search !== "" || !PAGES_BY_HOST.get(url.host)?.has(url.pathname)) return false;
  const cookies = cookieNames(request.headers.get("cookie"));
  if (cookies.has("franchise")) return false;
  // A hit skips proxy.ts, which keeps the session hint in step; send a mismatch through so it can.
  const hasSession = SESSION_COOKIES.some((n) => cookies.has(n));
  if (hasSession !== (cookies.get(SESSION_HINT_COOKIE) === "1")) return false;
  return !ROUTER_HEADERS.some((h) => request.headers.has(h));
}

function cookieNames(header) {
  const out = new Map();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return out;
}

export async function cachedPage(request, ctx, render, cache = caches.default, ttl = EDGE_TTL_S) {
  const key = new Request(request.url, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) {
    const out = new Response(hit.body, hit);
    // Browsers get the origin's max-age=0 back, so they still revalidate every navigation.
    out.headers.set("cache-control", hit.headers.get(ORIGIN_CC) ?? "public, max-age=0, must-revalidate");
    out.headers.delete(ORIGIN_CC);
    return out;
  }
  const res = await render();
  const cc = res.headers.get("cache-control") ?? "";
  // Only what Next itself marked public; never a response that sets a cookie.
  if (res.status !== 200 || !/\bpublic\b/.test(cc) || res.headers.has("set-cookie")) return res;
  const stored = new Response(res.clone().body, res);
  stored.headers.set(ORIGIN_CC, cc);
  // A STALE render is the old page while OpenNext regenerates it: keep it only briefly.
  const keep = res.headers.get("x-opennext-cache") === "STALE" ? EDGE_TTL_S : ttl;
  stored.headers.set("cache-control", `public, max-age=${keep}`);
  ctx.waitUntil(cache.put(key, stored));
  return res;
}

// Workers run before Cloudflare's cache, so a zone rule never sees these responses: keep a copy of the public pages here.
// Anonymous GETs only. A visitor with a session cookie or a query string, and any answer that sets a cookie, is never stored or shared.
const PAGES = new Set(["/", "/birthdays", "/cancellation", "/classes", "/community", "/contact", "/families", "/faq", "/founder", "/kids", "/membership", "/privacy", "/schools", "/the-place", "/whats-on"]);
const PUBLIC_PAGE = (path: string) => PAGES.has(path) || /^\/classes\/[^/]+$/.test(path);
const TTL_S = 60;
const BROWSER = "public, max-age=0, must-revalidate, s-maxage=60, stale-while-revalidate=300";
const SESSION_COOKIE = /session|auth|token/i;
const TEXT = /^text\/(html|plain)/i;

export type Ctx = { waitUntil(promise: Promise<unknown>): void };
type EdgeCache = Pick<Cache, "match" | "put">;

const workersCache = (): EdgeCache | undefined => (typeof caches === "undefined" ? undefined : (caches as unknown as { default: Cache }).default);

export function isCacheable(request: Request): boolean {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);
  if (url.search !== "" || !PUBLIC_PAGE(url.pathname)) return false;
  return !(request.headers.get("cookie") ?? "").split(";").some((part) => SESSION_COOKIE.test(part.split("=")[0]));
}

export async function throughEdgeCache(request: Request, ctx: Ctx, render: (request: Request) => Response | Promise<Response>, cache: EdgeCache | undefined = workersCache()): Promise<Response> {
  if (!cache || !isCacheable(request)) return render(request);
  const hit = await cache.match(request);
  if (hit) {
    const out = new Response(hit.body, hit);
    out.headers.set("cache-control", BROWSER);
    return out;
  }
  // The copy is for nobody in particular, so the render never sees a cookie.
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  const response = await render(new Request(request, { headers }));
  const storable = response.status === 200 && !response.headers.has("set-cookie") && !response.headers.has("cache-control") && TEXT.test(response.headers.get("content-type") ?? "");
  if (!storable) return response;
  // The Cache API keeps an entry for max-age and ignores s-maxage.
  const stored = new Response(response.clone().body, response);
  stored.headers.set("cache-control", `public, max-age=${TTL_S}`);
  ctx.waitUntil(cache.put(request, stored));
  const out = new Response(response.body, response);
  out.headers.set("cache-control", BROWSER);
  return out;
}

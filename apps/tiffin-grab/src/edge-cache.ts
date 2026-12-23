import { cachedPage, edgeTtl, isCacheablePage } from "@/cloudflare/page-cache.js";
import healthPages from "@/lib/routing/health-pages.json";
import publicPages from "@/lib/routing/public-pages.json";

// Matches next.config.ts headers(): browsers revalidate every view, the edge keeps a copy.
const PUBLIC_PAGE = "public, max-age=0, must-revalidate, s-maxage=60, stale-while-revalidate=300";
const PUBLIC_PATHS = new Set([...publicPages, ...healthPages]);

function withCacheControl(response: Response, value: string): Response {
  const out = new Response(response.body, response);
  out.headers.set("cache-control", value);
  return out;
}

/** No caching headers means one visitor's own answer. A public page keeps the back/forward cache. */
function ownCopy(request: Request, response: Response): Response {
  if (response.headers.has("cache-control")) return response;
  return withCacheControl(response, PUBLIC_PATHS.has(new URL(request.url).pathname) ? "private, no-cache" : "private, no-store");
}

type Ctx = { waitUntil(promise: Promise<unknown>): void };

const NO_CACHE = { match: async () => undefined, put: async () => {} };
/** A preview version shares caches.default with the live one, so it gets a cache that holds nothing. */
export const cacheFor = (env: unknown) => ((env as { PREVIEW_VERSION?: string }).PREVIEW_VERSION ? NO_CACHE : undefined);

export async function throughEdgeCache(request: Request, env: unknown, ctx: Ctx, render: (request: Request) => Promise<Response>, cache: unknown = cacheFor(env)): Promise<Response> {
  if (!isCacheablePage(request)) return ownCopy(request, await render(request));
  // These pages could read cookies, so a shared copy is rendered for nobody in particular.
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  const anonymous = new Request(request, { headers });
  const shared = async () => {
    const response = await render(anonymous);
    const page = response.status === 200 && !response.headers.has("cache-control") && !response.headers.has("set-cookie") && /^text\/html/i.test(response.headers.get("content-type") ?? "");
    return page ? withCacheControl(response, PUBLIC_PAGE) : ownCopy(request, response);
  };
  return cachedPage(request, ctx, shared, cache as Parameters<typeof cachedPage>[3], edgeTtl(request, env as Parameters<typeof edgeTtl>[1]));
}

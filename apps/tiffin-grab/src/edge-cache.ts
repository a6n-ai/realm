import { cachedPage, edgeTtl, isCacheablePage } from "@/cloudflare/page-cache.js";
import healthPages from "@/lib/routing/health-pages.json";
import publicPages from "@/lib/routing/public-pages.json";

// As next.config.ts headers() marks the public pages: browsers revalidate every view, the edge keeps a copy.
const PUBLIC_PAGE = "public, max-age=0, must-revalidate, s-maxage=60, stale-while-revalidate=300";
const PUBLIC_PATHS = new Set([...publicPages, ...healthPages]);

function withCacheControl(response: Response, value: string): Response {
  const out = new Response(response.body, response);
  out.headers.set("cache-control", value);
  return out;
}

/** An answer that says nothing about caching is one visitor's own. A public page keeps the back/forward cache. */
function ownCopy(request: Request, response: Response): Response {
  if (response.headers.has("cache-control")) return response;
  return withCacheControl(response, PUBLIC_PATHS.has(new URL(request.url).pathname) ? "private, no-cache" : "private, no-store");
}

type Ctx = { waitUntil(promise: Promise<unknown>): void };

const NO_CACHE = { match: async () => undefined, put: async () => {} };
/** A preview version (0% of traffic, beside the live one) shares caches.default with it, so it gets a cache that holds nothing. */
export const cacheFor = (env: unknown) => ((env as { PREVIEW_VERSION?: string }).PREVIEW_VERSION ? NO_CACHE : undefined);

/** The Worker's page cache (cloudflare/page-cache.js) around the TanStack app, with the same eligibility as on Next. */
export async function throughEdgeCache(request: Request, env: unknown, ctx: Ctx, render: (request: Request) => Promise<Response>, cache: unknown = cacheFor(env)): Promise<Response> {
  if (!isCacheablePage(request)) return ownCopy(request, await render(request));
  // Next's public pages cannot read cookies. These could, so a copy everyone gets is rendered for nobody in particular.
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

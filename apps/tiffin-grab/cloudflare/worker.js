// Custom Worker entry: OpenNext's fetch handler plus what both Workers share (cloudflare/app-worker.js): the Queue
// consumer, the Workflows that wake campaign sends and page refreshes (no cron), and the OptimoRoute poller Durable
// Object. wrangler.jsonc `main` points here.
import openNext from "../.open-next/worker.js";

export * from "../.open-next/worker.js";
export { CampaignWake, MealFillWake, OptimoPoller, RelayAudience, SiteRefreshWake } from "./app-worker.js";
import { beforeApp, queue } from "./app-worker.js";
import { cachedPage, edgeTtl, isCacheablePage } from "./page-cache.js";
import { cachedImage } from "./image.js";

export default {
  fetch(request, env, ctx) {
    const early = beforeApp(request, env, ctx);
    if (early) return early;
    if (request.method === "GET" && new URL(request.url).pathname === "/_next/image") return cachedImage(request, ctx, () => openNext.fetch(request, env, ctx));
    if (isCacheablePage(request)) return cachedPage(request, ctx, () => openNext.fetch(request, env, ctx), caches.default, edgeTtl(request, env));
    return openNext.fetch(request, env, ctx);
  },
  queue,
};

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

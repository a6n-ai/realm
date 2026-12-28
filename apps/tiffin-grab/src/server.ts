import { forwardEditor, type EditorBinding } from "@foundry/editor/server";
import handler from "@tanstack/react-start/server-entry";
import { cachedOrgs } from "@/lib/routing/front-door";
import { runFrontDoor } from "@/lib/routing/front-door-web";
import { loadOrgSnapshot } from "@/lib/routing/org-snapshot";
import { withRequestContext } from "./worker-context";
import { cacheFor, throughEdgeCache } from "./edge-cache";
import { beforeApp, queue } from "@/cloudflare/app-worker.js";
import { cachedCard, cachedImage, resizeImage } from "@/cloudflare/image.js";
import { trackRevalidation } from "./shims/revalidation";

// What the Worker holds besides pages (see cloudflare/app-worker.js); the names are the classes wrangler.production.jsonc binds.
export { CampaignWake, CompletePlansWake, MealFillWake, OptimoPoller, RelayAudience, RenewalRemindersWake, SiteRefreshWake } from "@/cloudflare/app-worker.js";

const orgs = cachedOrgs(loadOrgSnapshot, 60_000);
// Bridged "use server" actions (vite/server-actions.ts) run under this, so a revalidating write refreshes the page.
(globalThis as { __tgTrackActions?: typeof trackRevalidation }).__tgTrackActions = trackRevalidation;

const worker = {
  // One context per fetch, set up before the front door's database lookup.
  fetch: async (request: Request, env: unknown, ctx: { waitUntil(promise: Promise<unknown>): void }) => {
    const early = beforeApp(request, env, ctx);
    if (early) return early;
    // The email editor's page and files, served from this address by the shared editor Worker.
    const { EDITOR } = env as { EDITOR?: EditorBinding };
    const editor = EDITOR && forwardEditor(request, EDITOR);
    if (editor) return editor;
    const app = (r: Request) => withRequestContext(r, () => runFrontDoor(r, { orgs, handler: async (inner) => handler.fetch(inner) }));
    const path = new URL(request.url).pathname;
    const picture = request.method === "GET" && path === "/_next/image";
    const card = request.method === "GET" && path.startsWith("/api/refer-card/");
    const response = picture
      ? await cachedImage(request, ctx, () => resizeImage(request, env, app), cacheFor(env) as Parameters<typeof cachedImage>[3])
      : card
        ? await cachedCard(request, ctx, () => app(request), cacheFor(env) as Parameters<typeof cachedCard>[3])
        : await throughEdgeCache(request, env, ctx, app);
    // Some responses (redirects from fetch) carry immutable headers, so mark a copy.
    const marked = new Response(response.body, response);
    marked.headers.set("x-served-by", "tiffin-grab-start");
    return marked;
  },
  queue: queue as (batch: unknown, env: unknown) => Promise<void>,
};

export default worker;

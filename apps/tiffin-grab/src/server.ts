import handler from "@tanstack/react-start/server-entry";
import { cachedOrgs } from "@/lib/routing/front-door";
import { runFrontDoor } from "@/lib/routing/front-door-web";
import { loadOrgSnapshot } from "@/lib/routing/org-snapshot";
import { withRequestContext } from "./shims/opennext-cloudflare";
import { throughEdgeCache } from "./edge-cache";
import { trackRevalidation } from "./shims/revalidation";

const orgs = cachedOrgs(loadOrgSnapshot, 60_000);
// Bridged "use server" actions (vite/server-actions.ts) run under this, so a revalidating write refreshes the page.
(globalThis as { __tgTrackActions?: typeof trackRevalidation }).__tgTrackActions = trackRevalidation;

const worker = {
  // One context per fetch, set up before the front door's database lookup (see the opennext-cloudflare shim).
  fetch: async (request: Request, env: unknown, ctx: { waitUntil(promise: Promise<unknown>): void }) => {
    const response = await throughEdgeCache(request, env, ctx, (r) => withRequestContext(r, () => runFrontDoor(r, { orgs, handler: async (inner) => handler.fetch(inner) })));
    // Some responses (redirects from fetch) carry immutable headers, so mark a copy.
    const marked = new Response(response.body, response);
    marked.headers.set("x-served-by", "tiffin-grab-start");
    return marked;
  },
};

export default worker;

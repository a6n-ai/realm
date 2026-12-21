import handler from "@tanstack/react-start/server-entry";
import { runFrontDoor } from "@/lib/routing/front-door";
import { loadOrgSnapshot } from "@/lib/routing/org-snapshot";
import { withRequestContext } from "./worker-context";
import { trackRevalidation } from "./shims/revalidation";
import { type Ctx, throughEdgeCache } from "./edge-cache";

// Bridged "use server" actions (vite/server-actions.ts) run under this, so a revalidating write refreshes the page.
(globalThis as { __xpTrackActions?: typeof trackRevalidation }).__xpTrackActions = trackRevalidation;

const worker = {
  // One context per fetch, set up before the front door's database lookup.
  fetch: async (request: Request, _env: unknown, ctx: Ctx) => {
    const response = await throughEdgeCache(request, ctx, (anonymous) => withRequestContext(anonymous, () => runFrontDoor(anonymous, { orgs: loadOrgSnapshot, handler: async (inner) => handler.fetch(inner) })));
    // Some responses (redirects from fetch) carry immutable headers, so mark a copy.
    const marked = new Response(response.body, response);
    marked.headers.set("x-served-by", "xplorers-start");
    return marked;
  },
};

export default worker;

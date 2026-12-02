import handler from "@tanstack/react-start/server-entry";
import { cachedOrgs } from "@/lib/routing/front-door";
import { runFrontDoor } from "@/lib/routing/front-door-web";
import { loadOrgSnapshot } from "@/lib/routing/org-snapshot";
import { withRequestContext } from "./shims/opennext-cloudflare";

const orgs = cachedOrgs(loadOrgSnapshot, 60_000);

const worker = {
  // One context per fetch, set up before the front door's database lookup (see the opennext-cloudflare shim).
  fetch: (request: Request) => withRequestContext(request, () => runFrontDoor(request, { orgs, handler: async (r) => handler.fetch(r) })),
};

export default worker;

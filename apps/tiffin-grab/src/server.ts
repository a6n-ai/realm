import handler from "@tanstack/react-start/server-entry";
import { cachedOrgs } from "@/lib/routing/front-door";
import { runFrontDoor } from "@/lib/routing/front-door-web";
import { loadOrgSnapshot } from "@/lib/routing/org-snapshot";

const orgs = cachedOrgs(loadOrgSnapshot, 60_000);

const worker = { fetch: (request: Request) => runFrontDoor(request, { orgs, handler: async (r) => handler.fetch(r) }) };

export default worker;

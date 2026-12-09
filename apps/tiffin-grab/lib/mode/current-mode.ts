import { cookies, headers } from "@/lib/web/headers";
import type { PlanType } from "@/db/schema/enums";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { customerModes } from "./customer-modes";
import { openModes } from "./open-modes";
import { isRenewRoute, resolveMode } from "./resolve";

/** The signed-in customer's mode on /me pages (their loaders filter by it). */
export async function currentMode(userId: bigint): Promise<PlanType> {
  const h = await headers();
  // A TanStack server function is called at /_serverFn/..., not at the page's address; every caller is a /me page.
  const header = h.get("x-route");
  const route = header?.startsWith("/me") ? header : "/me";
  const open = isRenewRoute(route) ? await openModes(await resolveRequestOrg()) : undefined;
  return resolveMode(h.get("host"), await cookies(), await customerModes(userId), route, open);
}

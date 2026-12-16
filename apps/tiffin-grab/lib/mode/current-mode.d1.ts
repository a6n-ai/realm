import { cookies, headers } from "@/lib/web/headers";
import type { Db } from "@/db/d1/client";
import type { PlanType } from "@/db/schema/enums";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { customerModesD1 } from "./customer-modes.d1";
import { openModesD1 } from "./open-modes.d1";
import { isRenewRoute, resolveMode } from "./resolve";

/** The signed-in customer's mode on /me pages (their loaders filter by it). */
export async function currentModeD1(db: Db, userId: string): Promise<PlanType> {
  const h = await headers();
  // A TanStack server function is called at /_serverFn/..., not at the page's address; every caller is a /me page.
  const header = h.get("x-route");
  const route = header?.startsWith("/me") ? header : "/me";
  const open = isRenewRoute(route) ? await openModesD1(db, await resolveRequestOrg()) : undefined;
  return resolveMode(h.get("host"), await cookies(), await customerModesD1(db, userId), route, open);
}

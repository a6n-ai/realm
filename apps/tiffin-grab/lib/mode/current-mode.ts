import { cookies, headers } from "next/headers";
import type { PlanType } from "@/db/schema/enums";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { customerModes } from "./customer-modes";
import { openModes } from "./open-modes";
import { isRenewRoute, resolveMode } from "./resolve";

/** The signed-in customer's mode on /me pages (their loaders filter by it). */
export async function currentMode(userId: bigint): Promise<PlanType> {
  const h = await headers();
  const route = h.get("x-route") ?? "/me";
  const open = isRenewRoute(route) ? await openModes(await resolveRequestOrg()) : undefined;
  return resolveMode(h.get("host"), await cookies(), await customerModes(userId), route, open);
}

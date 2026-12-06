import { cookies, headers } from "next/headers";
import type { PlanType } from "@/db/schema/enums";
import { customerModes } from "./customer-modes";
import { resolveMode } from "./resolve";

/** The signed-in customer's mode on /me pages (their loaders filter by it). */
export async function currentMode(userId: bigint): Promise<PlanType> {
  const h = await headers();
  // A TanStack server function is called at /_serverFn/..., not at the page's address; every caller is a /me page.
  const route = h.get("x-route");
  return resolveMode(h.get("host"), await cookies(), await customerModes(userId), route?.startsWith("/me") ? route : "/me");
}

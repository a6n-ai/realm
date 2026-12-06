import { cookies, headers } from "next/headers";
import type { PlanType } from "@/db/schema/enums";
import { customerModes } from "./customer-modes";
import { resolveMode } from "./resolve";

/** The signed-in customer's mode on /me pages (their loaders filter by it). */
export async function currentMode(userId: bigint): Promise<PlanType> {
  return resolveMode((await headers()).get("host"), await cookies(), await customerModes(userId), (await headers()).get("x-route") ?? "/me");
}

"use server";

import { headers } from "@/lib/web/headers";
import { auth } from "./index";

export async function switchActiveOrganization(organizationId: string): Promise<void> {
  await auth.api.setActiveOrganization({ headers: await headers(), body: { organizationId } });
}

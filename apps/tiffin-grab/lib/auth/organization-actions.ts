"use server";

import { headers } from "@/lib/web/headers";
import { getAuthD1 } from "./index.d1";

export async function switchActiveOrganization(organizationId: string): Promise<void> {
  await getAuthD1().api.setActiveOrganization({ headers: await headers(), body: { organizationId } });
}

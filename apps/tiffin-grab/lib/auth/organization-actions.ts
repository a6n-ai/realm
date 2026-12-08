"use server";

import { headers } from "next/headers";
import { auth } from "./index";

export async function switchActiveOrganization(organizationId: string): Promise<void> {
  await auth.api.setActiveOrganization({ headers: await headers(), body: { organizationId } });
}

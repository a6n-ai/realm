import { db } from "@/db/d1/client";
import { organization } from "@/db/d1/schema";
import type { OrgSnapshot } from "./front-door";

export async function loadOrgSnapshot(): Promise<OrgSnapshot> {
  const rows = await db
    .select({ id: organization.id, clientCode: organization.clientCode, isDefault: organization.isDefaultLocation })
    .from(organization);
  const byCode = new Map<string, string>();
  for (const r of rows) if (r.clientCode) byCode.set(r.clientCode, r.id);
  return { byCode, defaultId: rows.find((r) => r.isDefault)?.id ?? null };
}

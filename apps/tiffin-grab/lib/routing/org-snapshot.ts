import { db } from "@/db/client";
import { organization } from "@/db/schema";
import type { OrgSnapshot } from "./front-door";

/** Every organization's client code and the default location: the table is a handful of rows. */
export async function loadOrgSnapshot(): Promise<OrgSnapshot> {
  const rows = await db
    .select({ id: organization.id, clientCode: organization.clientCode, isDefault: organization.isDefaultLocation })
    .from(organization);
  const byCode = new Map<string, string>();
  for (const r of rows) if (r.clientCode) byCode.set(r.clientCode, r.id);
  return { byCode, defaultId: rows.find((r) => r.isDefault)?.id ?? null };
}

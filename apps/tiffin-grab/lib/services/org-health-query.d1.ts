import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

/** One query per table for every visible org in `orgIds`; fails closed on an empty scope. */
export async function loadOrgHealthRows(db: Db, visible: Visible, orgIds: string[]) {
  if (noVisibleOrgs(visible) || orgIds.length === 0) return { members: [], customRoles: [] };
  const scoped = visible === "all" ? orgIds : orgIds.filter((id) => visible.includes(id));
  if (scoped.length === 0) return { members: [], customRoles: [] };
  const json = JSON.stringify(scoped);
  const [members, customRoles] = await Promise.all([
    db
      .select({ organizationId: s.member.organizationId, role: s.member.role })
      .from(s.member)
      .where(sql`${s.member.organizationId} in (select value from json_each(${json}))`),
    db
      .select({ organizationId: s.organizationRole.organizationId, role: s.organizationRole.role })
      .from(s.organizationRole)
      .where(sql`${s.organizationRole.organizationId} in (select value from json_each(${json}))`),
  ]);
  return { members, customRoles };
}

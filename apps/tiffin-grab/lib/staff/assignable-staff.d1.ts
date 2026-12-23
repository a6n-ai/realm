import { and, asc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { STAFF_ROLES } from "@/lib/roles";
import { defaultOrgIdD1, inDefaultClient } from "@/lib/staff/default-owner.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

const activeStaffWhere = () =>
  and(inArray(s.users.role, STAFF_ROLES), eq(s.users.isSystem, false), eq(s.users.status, "active"));

/**
 * Active, non-system staff who can own work of one client. `ownClient` is that client (null: the default client, as for Postgres'
 * `requireStaffOrg`): the default client's own staff, or another client's team. A client outside `visible` has nobody, and so does
 * an empty `visible`, so an owner is never someone who cannot open the record.
 */
export async function assignableStaffWhere(db: Db, visible: Visible, ownClient: string | null): Promise<SQL | undefined> {
  if (noVisibleOrgs(visible)) return sql`1 = 0`;
  const main = await defaultOrgIdD1(db);
  const client = ownClient ?? main;
  if (client == null) return sql`1 = 0`;
  if (visible !== "all" && !visible.includes(client)) return sql`1 = 0`;
  if (client === main) return and(activeStaffWhere(), await inDefaultClient(db));
  const team = db.select({ id: s.member.userId }).from(s.member).where(and(eq(s.member.organizationId, client), isNotNull(s.member.userId)));
  return and(activeStaffWhere(), inArray(s.users.id, team));
}

/** The default client's own staff for it; another client's staff see only their own team. */
export async function listAssignableStaff(db: Db, visible: Visible, ownClient: string | null): Promise<{ publicId: string; name: string }[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db
    .select({ publicId: s.users.id, name: s.users.name })
    .from(s.users)
    .where(await assignableStaffWhere(db, visible, ownClient))
    .orderBy(asc(s.users.name));
  return rows.map((r) => ({ publicId: r.publicId, name: r.name ?? "Staff" }));
}

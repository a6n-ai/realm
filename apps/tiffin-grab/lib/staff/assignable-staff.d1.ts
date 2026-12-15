import { and, asc, eq, inArray, isNotNull, ne, notExists, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { STAFF_ROLES } from "@/lib/roles";
import { defaultOrgIdD1 } from "@/lib/staff/default-owner.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

const activeStaffWhere = () =>
  and(inArray(s.users.role, STAFF_ROLES), eq(s.users.isSystem, false), eq(s.users.status, "active"));

/**
 * Filter matching active, non-system staff visible to the caller:
 * the default client's own staff (its members plus untied staff) when `visible` reaches it,
 * and otherwise only members of organizations in `visible`. Fails closed on empty `visible`.
 */
export async function assignableStaffWhere(db: Db, visible: Visible): Promise<SQL | undefined> {
  if (noVisibleOrgs(visible)) return sql`1 = 0`;
  const active = activeStaffWhere();
  const main = await defaultOrgIdD1(db);
  const inDefault = main
    ? (() => {
        const membersHere = db.select({ id: s.member.userId }).from(s.member).where(eq(s.member.organizationId, main));
        const membersElsewhere = db
          .select({ id: s.member.userId })
          .from(s.member)
          .where(and(ne(s.member.organizationId, main), isNotNull(s.member.userId)));
        const invitedElsewhere = db
          .select({ id: s.invitation.id })
          .from(s.invitation)
          .where(and(eq(s.invitation.email, s.users.email), ne(s.invitation.organizationId, main), eq(s.invitation.status, "pending")));
        return or(inArray(s.users.id, membersHere), and(notInArray(s.users.id, membersElsewhere), notExists(invitedElsewhere)));
      })()
    : undefined;

  if (visible === "all") return inDefault ? and(active, inDefault) : active;

  const team = db
    .select({ id: s.member.userId })
    .from(s.member)
    .where(and(orgScope(s.member.organizationId, visible), isNotNull(s.member.userId)));
  if (main != null && visible.includes(main)) {
    return visible.length === 1 ? and(active, inDefault) : and(active, or(inDefault, inArray(s.users.id, team)));
  }
  return and(active, inArray(s.users.id, team));
}

/** The default client's own staff for it; another client's staff see only their own team. */
export async function listAssignableStaff(db: Db, visible: Visible): Promise<{ publicId: string; name: string }[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db
    .select({ publicId: s.users.id, name: s.users.name })
    .from(s.users)
    .where(await assignableStaffWhere(db, visible))
    .orderBy(asc(s.users.name));
  return rows.map((r) => ({ publicId: r.publicId, name: r.name ?? "Staff" }));
}

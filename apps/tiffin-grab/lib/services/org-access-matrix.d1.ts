import type { Permissions } from "@foundry/auth";
import { NotFoundError } from "@foundry/commons";
import type { AccessRow } from "@foundry/crm";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { orgRoles } from "@/lib/auth/permissions";
import { sees, type Visible } from "@/lib/tenant/org-scope.d1";

export type AccessMatrix = {
  rows: AccessRow[];
  platformAdmins: { name: string; email: string }[];
  /** Member ids whose role list resolves to nothing (empty, or only deleted custom roles). */
  noRole: string[];
};

export type MemberAccess = {
  roles: string[];
  statements: Permissions[];
  permissions: Permissions;
  grants: Record<string, Record<string, string[]>>;
  unresolved: string[];
};

export function resolveMemberAccessD1(memberRole: string, customRoles: Record<string, Permissions>): MemberAccess {
  const roles: string[] = [];
  const statements: Permissions[] = [];
  const unresolved: string[] = [];
  const permissions: Record<string, Set<string>> = {};
  const grants: Record<string, Record<string, string[]>> = {};
  for (const raw of memberRole.split(",")) {
    const name = raw.trim();
    if (!name) continue;
    const granted = Object.hasOwn(orgRoles, name)
      ? (orgRoles as Record<string, { statements: Permissions }>)[name]!.statements
      : Object.hasOwn(customRoles, name)
        ? customRoles[name]
        : undefined;
    if (!granted) {
      unresolved.push(name);
      continue;
    }
    roles.push(name);
    statements.push(granted);
    for (const [resource, actions] of Object.entries(granted)) {
      const set = (permissions[resource] ??= new Set());
      const byAction = (grants[resource] ??= {});
      for (const action of actions) {
        set.add(action);
        (byAction[action] ??= []).push(name);
      }
    }
  }
  return {
    roles,
    statements,
    permissions: Object.fromEntries(Object.entries(permissions).map(([k, v]) => [k, [...v]])),
    grants,
    unresolved,
  };
}

/** One org's who-has-what, failing closed when `organizationId` is outside `visible`. */
export async function getOrgAccessMatrix(
  db: Db,
  visible: Visible,
  organizationId: string,
  requirePermissionIn?: (orgId: string, p: Record<string, string[]>) => Promise<void>,
): Promise<AccessMatrix> {
  if (!sees(visible, organizationId)) throw new NotFoundError("Organization not found");
  await requirePermissionIn?.(organizationId, { member: ["update"] });
  const [members, customRows, admins] = await Promise.all([
    db
      .select({ id: s.member.id, role: s.member.role, name: s.users.name, email: s.users.email })
      .from(s.member)
      .innerJoin(s.users, eq(s.users.id, s.member.userId))
      .where(eq(s.member.organizationId, organizationId)),
    db
      .select({ role: s.organizationRole.role, permission: s.organizationRole.permission })
      .from(s.organizationRole)
      .where(eq(s.organizationRole.organizationId, organizationId)),
    db
      .select({ name: s.users.name, email: s.users.email })
      .from(s.users)
      .where(eq(s.users.platformRole, "super_admin")),
  ]);
  const customRoles: Record<string, Permissions> = {};
  for (const r of customRows) customRoles[r.role] = JSON.parse(r.permission) as Permissions;

  const rows: AccessRow[] = [];
  const noRole: string[] = [];
  for (const m of members) {
    const access = resolveMemberAccessD1(m.role, customRoles);
    if (access.roles.length === 0) noRole.push(m.id);
    rows.push({
      id: m.id,
      name: m.name ?? m.email,
      email: m.email,
      roles: access.roles,
      permissions: access.permissions,
      grants: access.grants,
    });
  }
  return {
    rows,
    platformAdmins: admins.map((a) => ({ name: a.name ?? a.email, email: a.email })),
    noRole,
  };
}

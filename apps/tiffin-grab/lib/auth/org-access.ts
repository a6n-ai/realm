import { cache } from "@/lib/runtime/request-cache";
import { AuthError, ForbiddenError } from "@foundry/commons";
import { resolveOrgAccess, type OrgAccess, type Permissions } from "@foundry/auth";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { member, organizationRole, users } from "@/db/schema";
import { getDefaultOrgId } from "@/lib/services/organizations.service";
import { ac, orgRoles } from "./permissions";
import { resolveMemberAccess } from "./org-access.pure";

export * from "./org-access.pure";
import { getSession } from "./session";
import { isCustomerRole } from "@/lib/roles";

export const memberRoleIn = cache(async (organizationId: string, userId: bigint): Promise<string | null> => {
  const [row] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)));
  return row?.role ?? null;
});

/** memberRoleIn for a public id: one round trip instead of user id then member row. No such user reads as no member row. */
export const memberRoleOf = cache(async (organizationId: string, publicId: string): Promise<string | null> => {
  const [row] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, sql`(select ${users.id} from ${users} where ${users.publicId} = ${publicId} limit 1)`)));
  return row?.role ?? null;
});

/** Access in one specific org: the caller's own member row there, never the active org's. */
export const getOrgAccessFor = cache(async (organizationId: string): Promise<OrgAccess> => {
  const session = await getSession();
  if (!session) throw new AuthError();
  const base = {
    platformRole: session.user.platformRole,
    userId: session.user.id,
    organizationId,
    roles: orgRoles,
    ac,
  };
  if (session.user.platformRole === "super_admin") {
    return resolveOrgAccess({ ...base, memberRole: null, customRoles: {} });
  }
  // users.role stays the staff/customer marker: a customer holding a member row (the old seed wrote
  // one for everyone) must not reach staff actions through it.
  if (isCustomerRole(session.user.role)) return { kind: "none" };
  const memberRole = await memberRoleOf(organizationId, session.user.id);
  if (memberRole == null) return { kind: "none" };
  const custom = memberRole
    .split(",")
    .map((r) => r.trim())
    .filter((r) => r && !Object.hasOwn(orgRoles, r));
  const customRoles: Record<string, Permissions> = {};
  if (custom.length) {
    // Read the table directly: auth.api.listOrgRoles demands ac:read, which most custom roles lack.
    // Better Auth stores `permission` as JSON text.
    const rows = await db
      .select({ role: organizationRole.role, permission: organizationRole.permission })
      .from(organizationRole)
      .where(and(eq(organizationRole.organizationId, organizationId), inArray(organizationRole.role, custom)));
    for (const r of rows) customRoles[r.role] = JSON.parse(r.permission) as Permissions;
  }
  const { roles, statements } = resolveMemberAccess(memberRole, customRoles);
  // Built-in roles keep their orgRoles object: requireOwnerToGrant compares by identity.
  const builtIns = orgRoles as Record<string, ReturnType<typeof ac.newRole>>;
  return {
    kind: "member",
    userId: session.user.id,
    organizationId,
    roles: roles.map((name, i) => (Object.hasOwn(builtIns, name) ? builtIns[name] : ac.newRole(statements[i]))),
  };
});


export const getOrgAccess = cache(async (): Promise<OrgAccess> => {
  const session = await getSession();
  if (!session) throw new AuthError();
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) {
    return resolveOrgAccess({
      platformRole: session.user.platformRole,
      userId: session.user.id,
      organizationId: null,
      memberRole: null,
      customRoles: {},
      roles: orgRoles,
      ac,
    });
  }
  return getOrgAccessFor(organizationId);
});

/**
 * Where a staff request reads and writes settings: the organization the permission guard checked. Never use
 * `resolveRequestOrg` for staff work; it follows the `franchise` cookie, which the browser sets.
 * null = the shared rows, which belong to the default client and are what public pages read.
 */
export const requireStaffOrg = cache(async (): Promise<string | null> => {
  const session = await getSession();
  const organizationId = session?.session.activeOrganizationId;
  if (!organizationId) {
    if (session?.user.platformRole === "super_admin") return null;
    throw new ForbiddenError("Pick an organization first.");
  }
  return organizationId === (await getDefaultOrgId()) ? null : organizationId;
});

export async function getActiveRoleLabel(): Promise<string | null> {
  const session = await getSession();
  if (!session) return null;
  if (session.user.platformRole === "super_admin") return "Super admin";
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) return null;
  const role = await memberRoleOf(organizationId, session.user.id);
  return role != null ? role.split(",").map((r) => r.trim().replaceAll("_", " ")).filter(Boolean).join(", ") : null;
}


/** null when the org has no role by that name. */
export async function rolePermissions(organizationId: string, role: string): Promise<Permissions | null> {
  const builtIn = (orgRoles as Record<string, { statements: Permissions } | undefined>)[role];
  if (Object.hasOwn(orgRoles, role) && builtIn) return builtIn.statements;
  const [row] = await db
    .select({ permission: organizationRole.permission })
    .from(organizationRole)
    .where(and(eq(organizationRole.organizationId, organizationId), eq(organizationRole.role, role)));
  return row ? (JSON.parse(row.permission) as Permissions) : null;
}

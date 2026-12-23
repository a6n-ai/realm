import { AuthError, ForbiddenError } from "@foundry/commons";
import { createOrgPermissionGuards, type OrgAccess } from "@foundry/auth";
import { forbidden } from "@/lib/web/navigation";
import { db } from "@/db/d1/client";
import { getSession } from "./session.d1";
import { isPerClient } from "./client-permissions";
import { cache } from "@/lib/runtime/request-cache";
import { getDefaultOrgId } from "@/lib/services/organizations.service.d1";
import { isForbiddenDenial } from "./forbidden-denial";
import { effectivePermissions, getOrgAccess, getOrgAccessFor, rolePermissions } from "./org-access.d1";
import { orgRoles } from "./permissions";
import { getCloudflareContext } from "@/lib/runtime/cloudflare-context";
import { AUDIT_REPEAT_WINDOW_MS } from "@/lib/identity/audit.pure";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { shouldAuditBypass } from "./bypass-audit";
import { isStaffRole } from "@/lib/roles";

const seenPerRequest = new WeakMap<object, Set<string>>();

function bypassesSeenThisRequest(): Set<string> {
  let ctx: object | undefined;
  try {
    ctx = getCloudflareContext().ctx;
  } catch {
    ctx = undefined;
  }
  if (!ctx) return new Set(); // off Workers (dev, tests): no request scope, nothing to dedupe against
  let seen = seenPerRequest.get(ctx);
  if (!seen) seenPerRequest.set(ctx, (seen = new Set()));
  return seen;
}

const onPlatformBypass = async (userId: string, perms: Record<string, string[]>) => {
  if (!shouldAuditBypass(bypassesSeenThisRequest(), userId, perms)) return;
  return recordAuditD1(db, {
    entity: "auth",
    entityPublicId: userId,
    operation: "update",
    changes: { _action: "platform_bypass", perms },
    createdBy: userId,
  }, { skipRepeatWithinMs: AUDIT_REPEAT_WINDOW_MS });
};

const defaultOrgId = cache(() => getDefaultOrgId(db));

/** Roles say what the caller was given; the client says what exists for it. */
function clientGuards(getAccess: () => Promise<OrgAccess>) {
  /** The role guards, over no access at all when the permission does not exist for the caller's client. */
  async function guardsOver(perms: Record<string, string[]>) {
    const perClient = isPerClient(perms);
    const [access, main] = await Promise.all([getAccess(), perClient ? null : defaultOrgId()]);
    const outside = !perClient && access.kind === "member" && access.organizationId !== main;
    return createOrgPermissionGuards({ getAccess: async () => (outside ? { kind: "none" } : access), onPlatformBypass });
  }
  return {
    can: async (perms: Record<string, string[]>) => (await guardsOver(perms)).can(perms),
    requirePermission: async (perms: Record<string, string[]>) => (await guardsOver(perms)).requirePermission(perms),
  };
}

export const { can, requirePermission } = clientGuards(getOrgAccess);

/**
 * For page and layout renders: a denial shows the no-access page. Server actions and route handlers keep
 * `requirePermission`, so they still return the refusal text.
 */
export async function requirePagePermission(perms: Record<string, string[]>): Promise<void> {
  try {
    await requirePermission(perms);
  } catch (error) {
    if (isForbiddenDenial(error)) forbidden();
    throw error;
  }
}

const guardsFor = (organizationId: string) => clientGuards(() => getOrgAccessFor(organizationId));

export const canIn = (organizationId: string, perms: Record<string, string[]>) => guardsFor(organizationId).can(perms);

/** Use for writes to an org taken from input. */
export const requirePermissionIn = (organizationId: string, perms: Record<string, string[]>) =>
  guardsFor(organizationId).requirePermission(perms);

/** Assigning or removing `owner` (also inside a comma list) takes owner in that org, or super_admin. */
export async function requireOwnerToGrant(organizationId: string, ...roles: (string | null | undefined)[]): Promise<void> {
  if (!roles.some((r) => r?.split(",").some((x) => x.trim() === "owner"))) return;
  const access = await getOrgAccessFor(organizationId);
  if (access.kind === "platform") return;
  if (access.kind === "member" && access.roles.includes(orgRoles.owner)) return;
  throw new ForbiddenError();
}

/** Can the caller hand out `role` (a comma list too) in that org? Owner and platform admins may hand out anything; others only what they hold. */
export async function canAssignRole(organizationId: string, role: string): Promise<boolean> {
  const access = await getOrgAccessFor(organizationId);
  if (access.kind === "platform") return true;
  if (access.kind === "member" && access.roles.includes(orgRoles.owner)) return true;
  const held = effectivePermissions(access);
  for (const name of role.split(",").map((r) => r.trim()).filter(Boolean)) {
    const granted = await rolePermissions(organizationId, name);
    if (!granted) return false; // unknown role: never assignable
    for (const [resource, actions] of Object.entries(granted)) {
      if (!(actions as string[]).every((a) => held[resource]?.includes(a))) return false;
    }
  }
  return true;
}

/** A role may not grant more than the caller holds in that org (`owner` itself stays with requireOwnerToGrant). */
export async function requireCanAssignRole(organizationId: string, role: string): Promise<void> {
  if (!(await canAssignRole(organizationId, role))) {
    throw new ForbiddenError(`You can't assign the role "${role}": it grants permissions you don't hold.`);
  }
}

/**
 * Acting on a member needs everything their CURRENT roles grant. Deleted role names grant nothing and are skipped, or
 * that member would be out of reach for all but owners.
 */
export async function requireCanActOnRoles(organizationId: string, roleList: string | null | undefined): Promise<void> {
  const names = (roleList ?? "").split(",").map((r) => r.trim()).filter(Boolean);
  for (const name of names) {
    if (!(await rolePermissions(organizationId, name))) continue;
    await requireCanAssignRole(organizationId, name);
  }
}

/** Signed-in staff account (not a customer). For routes with no domain permission, like generic uploads. */
export async function assertStaffSession(): Promise<void> {
  const session = await getSession();
  if (!session?.user) throw new AuthError();
  if (!isStaffRole(session.user.role)) throw new ForbiddenError();
}

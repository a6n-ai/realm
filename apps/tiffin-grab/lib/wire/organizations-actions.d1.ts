"use server";
// The organization admin actions as client components call them: the PG names and arguments. The actor comes from the session, the permission
// checks from Better Auth, and the cache effects are bound here; the data steps are lib/services/organizations-actions.d1.
import { db } from "@/db/d1/client";
import { requireCanActOnRoles, requireCanAssignRole, requireOwnerToGrant, requirePermissionIn } from "@/lib/auth/guards.d1";
import { getRoleOptionsD1 } from "@/lib/auth/role-options.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { evictPublicPagesD1 } from "@/lib/landing/public-cache.d1";
import { invalidateFilterOptions } from "@/lib/list/filter-options-cache";
import { revalidatePath } from "@/lib/web/cache";
import * as org from "@/lib/services/organizations-actions.d1";
import type { MemberRole, UpdateOrganizationInput } from "@/lib/services/organizations.service.d1";

export type { CreateClientResult } from "@/lib/services/organizations-actions.d1";
export type { UserSearchRow } from "@/lib/services/organizations.service.d1";

async function ctx() {
  const session = await getSession();
  const visible = await resolveSessionVisibleOrgIds(session);
  const actor: org.OrgActor = { userId: session?.user.id ?? "", visible };
  const guards: org.OrgGuards = {
    requirePermissionIn,
    roleOptions: (organizationId) => getRoleOptionsD1(db, visible, organizationId),
    requireOwnerToGrant: (organizationId, role) => requireOwnerToGrant(organizationId, role),
    requireCanAssignRole,
    requireCanActOnRoles,
  };
  const fx: org.OrgEffects = {
    audit: (e) => recordAuditD1(db, e),
    invalidateFilterOptions,
    evictPublicPages: () => evictPublicPagesD1(db),
    revalidate: (path) => revalidatePath(path),
  };
  return { actor, guards, fx };
}

export async function createClient(name: string, clientCode: string) {
  const { actor, guards, fx } = await ctx();
  return org.createClient(db, actor, guards, fx, name, clientCode);
}
export async function addMemberAction(organizationId: string, userId: string, role: MemberRole) {
  const { actor, guards, fx } = await ctx();
  return org.addMemberAction(db, actor, guards, fx, organizationId, userId, role);
}
export async function updateOrganizationAction(id: string, fields: UpdateOrganizationInput) {
  const { actor, guards, fx } = await ctx();
  return org.updateOrganizationAction(db, actor, guards, fx, id, fields);
}
export async function removeMemberAction(organizationId: string, userId: string) {
  const { actor, guards, fx } = await ctx();
  return org.removeMemberAction(db, actor, guards, fx, organizationId, userId);
}
export async function searchUsersByEmailAction(query: string) {
  const { actor, guards } = await ctx();
  return org.searchUsersByEmailAction(db, actor, guards, query);
}

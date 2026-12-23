// D1 sibling of organizations-actions.ts: the data steps of the server actions. The session, the permission checks (Better Auth) and
// revalidation stay in the action wrapper and arrive as `guards`/`effects`; every function takes the actor (`userId` from the session,
// `visible` from the permission resolver) and fails closed on an organization outside it.
import { AuthError, ForbiddenError } from "@foundry/commons";
import { and, eq } from "drizzle-orm";
import { makePublicId } from "@foundry/database";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { commit, guard } from "@/lib/menu/batch.d1";
import { sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { addMember, getDefaultOrgId, searchUsersByEmail, updateOrganization, type MemberRole, type UpdateOrganizationInput, type UpdateOrganizationResult, type UserSearchRow } from "./organizations.service.d1";

export type OrgActor = { userId: string; visible: Visible };

/** The Better Auth side of each action, resolved outside the database. Each throws ForbiddenError/AuthError when refused. */
export type OrgGuards = {
  requirePermissionIn(organizationId: string, permission: Record<string, string[]>): Promise<void>;
  roleOptions(organizationId: string): Promise<{ value: string }[]>;
  requireOwnerToGrant(organizationId: string, role: string | null): Promise<void>;
  requireCanAssignRole(organizationId: string, role: string): Promise<void>;
  requireCanActOnRoles(organizationId: string, role: string | null): Promise<void>;
};
export type OrgEffects = {
  audit?: (e: { entity: "member"; entityPublicId: string; operation: "create" | "delete"; changes: Record<string, unknown>; createdBy: string }) => Promise<void>;
  invalidateFilterOptions?: () => Promise<void>;
  evictPublicPages?: () => Promise<void>;
  revalidate?: (path: string) => void;
};

type Refused = { ok: false; error: string };
const refusal = (e: unknown): Refused | null => (e instanceof ForbiddenError || e instanceof AuthError ? { ok: false, error: e.message } : null);
const newOrgId = makePublicId("org");
const newMemberId = makePublicId("mem");

export type CreateClientResult = { ok: true; id: string } | Refused;

/**
 * Writes the organization and its owner member row in ONE batch (the org plugin has `allowUserToCreateOrganization: false`). Who may
 * add a client: staff who can update the default one, and the default client must be one the actor sees.
 */
export async function createClient(db: Db, actor: OrgActor, guards: OrgGuards, fx: OrgEffects, name: string, clientCode: string): Promise<CreateClientResult> {
  const defaultId = await getDefaultOrgId(db);
  if (!defaultId) return { ok: false, error: "No default client is set up." };
  if (!sees(actor.visible, defaultId)) throw new ForbiddenError();
  await guards.requirePermissionIn(defaultId, { organization: ["update"] });
  const id = newOrgId();
  try {
    await commit(db, [
      guard("NOT EXISTS (SELECT 1 FROM organization WHERE client_code = ? OR slug = ?)", [clientCode, clientCode]),
      db.insert(s.organization).values({ id, name, slug: clientCode, clientCode } as never),
      db.insert(s.member).values({ id: newMemberId(), organizationId: id, userId: actor.userId, role: "owner" } as never),
    ], () => new Error("That client code is already in use."));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Organization creation failed." };
  }
  await fx.invalidateFilterOptions?.();
  fx.revalidate?.("/dashboard/organization/settings");
  await fx.evictPublicPages?.();
  return { ok: true, id };
}

export async function addMemberAction(db: Db, actor: OrgActor, guards: OrgGuards, fx: OrgEffects, organizationId: string, userId: string, role: MemberRole): Promise<{ ok: true } | Refused> {
  try {
    if (!sees(actor.visible, organizationId)) throw new ForbiddenError();
    await guards.requirePermissionIn(organizationId, { member: ["update"] });
    // `role` is only typed: a server action receives whatever the client sends.
    if (!(await guards.roleOptions(organizationId)).some((o) => o.value === role)) return { ok: false, error: "Unknown role." };
    await guards.requireOwnerToGrant(organizationId, role);
    await guards.requireCanAssignRole(organizationId, role);
    try {
      await addMember(db, actor.visible, organizationId, userId, role);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Could not add member." };
    }
    await fx.audit?.({ entity: "member", entityPublicId: userId, operation: "create", changes: { organizationId, role }, createdBy: actor.userId });
    fx.revalidate?.(`/dashboard/organization/settings/${organizationId}`);
    return { ok: true };
  } catch (e) {
    const r = refusal(e);
    if (r) return r;
    throw e;
  }
}

export async function updateOrganizationAction(db: Db, actor: OrgActor, guards: OrgGuards, fx: OrgEffects, id: string, fields: UpdateOrganizationInput): Promise<UpdateOrganizationResult> {
  if (!sees(actor.visible, id)) throw new ForbiddenError();
  await guards.requirePermissionIn(id, { organization: ["update"] });
  const result = await updateOrganization(db, actor.visible, id, fields, fx.invalidateFilterOptions);
  if (result.ok) {
    fx.revalidate?.(`/dashboard/organization/settings/${id}`);
    await fx.evictPublicPages?.();
  }
  return result;
}

/**
 * Removes a member. The last-owner rule sits INSIDE the delete (guard), so two staff removing the two owners at once cannot leave the
 * organization with none.
 */
export async function removeMemberAction(db: Db, actor: OrgActor, guards: OrgGuards, fx: OrgEffects, organizationId: string, userId: string): Promise<{ ok: true } | Refused> {
  try {
    if (!sees(actor.visible, organizationId)) throw new ForbiddenError();
    await guards.requirePermissionIn(organizationId, { member: ["update"] });
    if (actor.userId === userId) return { ok: false, error: "You can't remove yourself from the organization." };
    const [row] = await db.select({ role: s.member.role }).from(s.member).where(and(eq(s.member.organizationId, organizationId), eq(s.member.userId, userId))).limit(1);
    const current = row?.role ?? null;
    await guards.requireOwnerToGrant(organizationId, current);
    // Removing someone who holds more than you is as much an escalation as granting it.
    await guards.requireCanActOnRoles(organizationId, current);
    const owners = "(SELECT count(*) FROM member WHERE organization_id = ?1 AND (',' || replace(role, ' ', '') || ',') LIKE '%,owner,%')";
    const isOwner = "EXISTS (SELECT 1 FROM member WHERE organization_id = ?1 AND user_id = ?2 AND (',' || replace(role, ' ', '') || ',') LIKE '%,owner,%')";
    try {
      await commit(db, [
        guard(`NOT ${isOwner} OR ${owners} > 1`, [organizationId, userId]),
        db.delete(s.member).where(and(eq(s.member.organizationId, organizationId), eq(s.member.userId, userId))),
      ], () => new Error("An organization needs at least one owner"));
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Could not remove member." };
    }
    await fx.audit?.({ entity: "member", entityPublicId: userId, operation: "delete", changes: { organizationId, role: current }, createdBy: actor.userId });
    fx.revalidate?.(`/dashboard/organization/settings/${organizationId}`);
    return { ok: true };
  } catch (e) {
    const r = refusal(e);
    if (r) return r;
    throw e;
  }
}

/** Takes the default client's staff, and matches only users the actor may see (see searchUsersByEmail). */
export async function searchUsersByEmailAction(db: Db, actor: OrgActor, guards: OrgGuards, query: string): Promise<UserSearchRow[]> {
  const defaultId = await getDefaultOrgId(db);
  if (!defaultId || !sees(actor.visible, defaultId)) throw new ForbiddenError();
  await guards.requirePermissionIn(defaultId, { member: ["update"] });
  return searchUsersByEmail(db, actor.visible, query);
}


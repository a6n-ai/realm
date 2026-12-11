"use server";
import { AuthError, ForbiddenError } from "@foundry/commons";

import { revalidatePath } from "@/lib/web/cache";
import { and, eq } from "drizzle-orm";
import { db, onCommit } from "@/db/client";
import { member, organization } from "@/db/schema";
import { systemUserId, userIdByPublicId } from "@/lib/identity/user-ids";
import { requireCanActOnRoles, requireCanAssignRole, requireOwnerToGrant, requirePermissionIn } from "@/lib/auth/guards";
import { getRoleOptions } from "@/lib/auth/role-options";
import { getSession } from "@/lib/auth/session";
import { recordAudit } from "@/lib/identity/audit";
import {
  addMember,
  countOwners,
  getDefaultOrgId,
  removeMember,
  searchUsersByEmail,
  updateOrganization,
  type MemberRole,
  type UpdateOrganizationInput,
  type UpdateOrganizationResult,
  type UserSearchRow,
} from "./organizations.service";
import { evictPublicPages } from "@/lib/landing/public-cache";
import { invalidateFilterOptions } from "@/lib/list/filter-options-cache";

// The target member's current role, so removing or demoting an owner needs owner too.
async function currentMemberRole(organizationId: string, userPublicId: string): Promise<string | null> {
  const userId = await userIdByPublicId(userPublicId);
  if (!userId) return null;
  const [row] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)));
  return row?.role ?? null;
}

export type CreateClientResult = { ok: true; id: string } | { ok: false; error: string };

// Better-auth's user id is the stringified users.id bigint, never the publicId getSession() exposes.
// Falls back to the seeded system user outside a request (scripts, tests).
async function resolveActingUserId(): Promise<bigint | null> {
  const session = await getSession();
  if (session?.user.id) {
    const id = await userIdByPublicId(session.user.id);
    if (id) return id;
  }
  return systemUserId();
}

// Writes the organization and owner member rows directly: the org plugin has `allowUserToCreateOrganization: false`.
// Who may add a client: staff who can update the default one.
export async function createClient(name: string, clientCode: string): Promise<CreateClientResult> {
  const defaultId = await getDefaultOrgId();
  if (!defaultId) return { ok: false, error: "No default client is set up." };
  await requirePermissionIn(defaultId, { organization: ["update"] });
  try {
    const actingUserId = await resolveActingUserId();
    if (!actingUserId) return { ok: false, error: "No user available to create this organization." };

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(organization)
        .values({ name, slug: clientCode, clientCode })
        .returning({ id: organization.id });
      if (!created) throw new Error("Organization creation failed.");

      await tx.insert(member).values({ organizationId: created.id, userId: actingUserId, role: "owner" });
      onCommit(invalidateFilterOptions);
      return created.id;
    });

    revalidatePath("/dashboard/organization/settings");
    await evictPublicPages();
    return { ok: true, id: createdId };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Organization creation failed." };
  }
}

export async function addMemberAction(
  organizationId: string,
  userPublicId: string,
  role: MemberRole,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // Refusals come back as values: production builds redact thrown server-action errors.
  try {
    return await addMemberChecked(organizationId, userPublicId, role);
  } catch (e) {
    if (e instanceof ForbiddenError || e instanceof AuthError) return { ok: false, error: e.message };
    throw e;
  }
}

async function addMemberChecked(
  organizationId: string,
  userPublicId: string,
  role: MemberRole,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requirePermissionIn(organizationId, { member: ["update"] });
  // `role` is only typed: a server action receives whatever the client sends.
  if (!(await getRoleOptions(organizationId)).some((o) => o.value === role)) {
    return { ok: false, error: "Unknown role." };
  }
  await requireOwnerToGrant(organizationId, role);
  await requireCanAssignRole(organizationId, role);
  try {
    await addMember(organizationId, userPublicId, role);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not add member." };
  }
  const session = await getSession();
  await recordAudit({
    entity: "member",
    entityPublicId: userPublicId,
    operation: "create",
    changes: { organizationId, role },
    createdBy: session ? await userIdByPublicId(session.user.id) : null,
  });
  revalidatePath(`/dashboard/organization/settings/${organizationId}`);
  return { ok: true };
}

export async function updateOrganizationAction(
  id: string,
  fields: UpdateOrganizationInput,
): Promise<UpdateOrganizationResult> {
  await requirePermissionIn(id, { organization: ["update"] });
  const result = await updateOrganization(id, fields);
  if (result.ok) {
    revalidatePath(`/dashboard/organization/settings/${id}`);
    await evictPublicPages();
  }
  return result;
}

export async function removeMemberAction(
  organizationId: string,
  userPublicId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // Refusals come back as values: production builds redact thrown server-action errors.
  try {
    return await removeMemberChecked(organizationId, userPublicId);
  } catch (e) {
    if (e instanceof ForbiddenError || e instanceof AuthError) return { ok: false, error: e.message };
    throw e;
  }
}

async function removeMemberChecked(
  organizationId: string,
  userPublicId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requirePermissionIn(organizationId, { member: ["update"] });
  const session = await getSession();
  if (session?.user.id === userPublicId) return { ok: false, error: "You can't remove yourself from the organization." };
  const current = await currentMemberRole(organizationId, userPublicId);
  await requireOwnerToGrant(organizationId, current);
  // Removing someone who holds more than you is as much an escalation as granting it.
  await requireCanActOnRoles(organizationId, current);
  const wasOwner = current?.split(",").some((r) => r.trim() === "owner") ?? false;
  if (wasOwner && (await countOwners(organizationId)) <= 1) {
    return { ok: false, error: "An organization needs at least one owner" };
  }
  await removeMember(organizationId, userPublicId);
  await recordAudit({
    entity: "member",
    entityPublicId: userPublicId,
    operation: "delete",
    changes: { organizationId, role: current },
    createdBy: session ? await userIdByPublicId(session.user.id) : null,
  });
  revalidatePath(`/dashboard/organization/settings/${organizationId}`);
  return { ok: true };
}

// Searches every account, customers included, so it takes the default client's staff.
export async function searchUsersByEmailAction(query: string): Promise<UserSearchRow[]> {
  const defaultId = await getDefaultOrgId();
  if (!defaultId) throw new ForbiddenError();
  await requirePermissionIn(defaultId, { member: ["update"] });
  return searchUsersByEmail(query);
}

"use server";

import { isCustomerRole } from "@/lib/roles";
import { StaffInviteError } from "@foundry/auth";
import { ForbiddenError, ValidationError } from "@foundry/commons";
import { and, eq } from "drizzle-orm";
import { headers } from "@/lib/web/headers";
import { db } from "@/db/d1/client";
import { invitation, member, users } from "@/db/d1/schema";
import { getAuthD1 } from "@/lib/auth/index.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action.d1";
import { sendStaffInviteLink, sendStaffSetupLink } from "@/lib/auth/invite-links.d1";
import { requireCanActOnRoles, requireCanAssignRole, requireOwnerToGrant, requirePermission, requirePermissionIn } from "@/lib/auth/guards.d1";
import { authApi } from "@/lib/auth/org-role-api.d1";
import { getRoleOptionsD1 } from "@/lib/auth/role-options.d1";
import { getSession } from "@/lib/auth/session.d1";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { countOwners, getMemberInOrg, getMemberOrganizations } from "@/lib/services/organizations.service.d1";
import { visible } from "@/lib/wire/viewer.d1";
import { ContactTakenError, usersService } from "@/lib/wire/users.d1";
import { inviteUser } from "@/lib/services/users-invite.d1";

export type UserStatusValue = "active" | "inactive" | "suspended" | "deleted";

const MEMBERS = "/dashboard/organization/people";
const MEMBER_UPDATE = { guard: { member: ["update"] }, revalidate: [MEMBERS] } as const;
const INVITE_PERMS = { invitation: ["create"], staff: ["invite"] };
const INVITATION_CREATE = { guard: INVITE_PERMS, revalidate: [MEMBERS] } as const;
const INVITATION_CANCEL = { guard: { invitation: ["cancel"] }, revalidate: [MEMBERS] } as const;

/**
 * users.* writes are global, so the permission follows the target: a member of the caller's active
 * org needs member:update there, a customer needs customer:manage, anyone else is out of reach.
 * super_admin passes the guard (audited) for any target.
 */
async function authorizeTarget(userPublicId: string): Promise<void> {
  const session = await getSession();
  if (session?.user.platformRole === "super_admin") return requirePermission({ member: ["update"] });
  const [target] = await db
    .select({ id: users.id, role: users.role, platformRole: users.platformRole })
    .from(users)
    .where(eq(users.id, userPublicId))
    .limit(1);
  if (!target || target.platformRole === "super_admin") throw new ForbiddenError();
  // An email change is an account takeover, so the caller needs member:update (and owner, for an
  // owner row) in EVERY org the target belongs to, not only the active one.
  const rows = await db
    .select({ organizationId: member.organizationId, role: member.role })
    .from(member)
    .where(eq(member.userId, target.id));
  if (rows.length) {
    for (const r of rows) {
      if (!r.organizationId) throw new ForbiddenError();
      await requirePermissionIn(r.organizationId, { member: ["update"] });
      await requireOwnerToGrant(r.organizationId, r.role);
    }
    // A customer account added to an org is still a customer: both checks apply.
    if (isCustomerRole(target.role)) await requirePermission({ customer: ["manage"] });
    return;
  }
  // Customers are global (the customers pages apply no org scope), so customer:manage is the whole check.
  if (isCustomerRole(target.role)) return requirePermission({ customer: ["manage"] });
  throw new ForbiddenError();
}

export async function setUserStatus(userId: string, status: UserStatusValue): Promise<ActionResult> {
  return staffAction({ revalidate: [MEMBERS] }, async () => {
    await authorizeTarget(userId);
    const session = await getSession();
    if ((session?.user as { publicId?: string })?.publicId === userId) {
      throw new ValidationError("Change your own account status from account settings.");
    }
    // setStatus, not update: a non-active status must take the user's sessions with it,
    // otherwise "suspended" only stops the next login and leaves the current one running.
    if (status === "deleted") await usersService.softDelete(userId);
    else await usersService.setStatus(userId, status);
  });
}

export async function setMemberRoles(memberId: string, roles: string[]): Promise<ActionResult> {
  return staffAction(MEMBER_UPDATE, async () => {
    const organizationId = (await getSession())?.session.activeOrganizationId;
    if (!organizationId) throw new ValidationError("Select an organization first.");
    await writeMemberRoles(organizationId, memberId, roles);
  });
}

/** Same write as setMemberRoles, for a client other than the active one (its staff section). */
export async function setMemberRolesIn(organizationId: string, memberId: string, roles: string[]): Promise<ActionResult> {
  return staffAction({ revalidate: [MEMBERS] }, async () => {
    await requirePermissionIn(organizationId, { member: ["update"] });
    await writeMemberRoles(organizationId, memberId, roles);
  });
}

async function writeMemberRoles(organizationId: string, memberId: string, roles: string[]): Promise<void> {
  const session = await getSession();
  if (!session) throw new ValidationError("Sign in again.");
  const target = await getMemberInOrg(db, await visible(), organizationId, memberId);
  if (!target) throw new ValidationError("Member not found in this organization.");
  if (target.userId === session.user.id) {
    throw new ValidationError("You can't change your own role");
  }
  const next = [...new Set(roles)];
  if (next.length === 0) throw new ValidationError("Remove from org instead");
  const known = new Set((await getRoleOptionsD1(db, await visible(), organizationId)).map((o) => o.value));
  if (next.some((r) => !known.has(r))) throw new ValidationError("Unknown role.");
  const current = target.role.split(",").map((r) => r.trim()).filter(Boolean);
  const added = next.filter((r) => !current.includes(r));
  await requireOwnerToGrant(organizationId, ...added, ...current);
  for (const role of added) await requireCanAssignRole(organizationId, role);
  // Nor change someone whose current roles hold more than you do (e.g. member:update demoting an admin).
  await requireCanActOnRoles(organizationId, target.role);
  const wasOwner = current.includes("owner");
  if (wasOwner && !next.includes("owner") && (await countOwners(db, await visible(), organizationId)) <= 1) {
    throw new ValidationError("An organization needs at least one owner");
  }
  await authApi(async () =>
    getAuthD1().api.updateMemberRole({ body: { memberId, role: next, organizationId }, headers: await headers() }),
  );
  await recordAuditD1(db, {
    entity: "member",
    entityPublicId: memberId,
    operation: "update",
    changes: { role: { from: target.role, to: next.join(",") }, organizationId },
    createdBy: session.user.id,
  });
}

/**
 * A phone or email held by another account is not an error to retry: it comes back as `taken`
 * with a link to the holder, so the form can offer to open that account.
 */
export async function adminUpdateContact(
  userId: string,
  input: { email?: string; phone?: string },
  opts: { removePhone?: boolean } = {},
): Promise<ActionResult<{ taken?: { message: string; holderHref: string } }>> {
  const targets = [
    `${MEMBERS}/${userId}`,
    [`/dashboard/customers/${userId}`, "layout"] as const,
    MEMBERS,
  ];
  return staffAction({ revalidate: targets }, async (): Promise<{ taken?: { message: string; holderHref: string } }> => {
    await authorizeTarget(userId);
    try {
      await usersService.updateContact(userId, opts.removePhone ? { phone: "" } : input, { nameClash: true, ...opts });
    } catch (e) {
      if (e instanceof ContactTakenError) {
        const { publicId, role } = e.holder;
        const base = isCustomerRole(role) ? "/dashboard/customers" : MEMBERS;
        return { taken: { message: e.message, holderHref: `${base}/${publicId}` } };
      }
      throw e;
    }
    return {};
  });
}

// With a password: the OTP reset code, so the admin never sees or issues a password. Without: they hold a member
// row, so createInvitation would throw USER_IS_ALREADY_A_MEMBER; re-send the invite with a link to /set-password.
export async function sendStaffAccessEmail(userId: string): Promise<ActionResult<{ email: string; kind: "invite" | "reset" }>> {
  return staffAction({}, async (): Promise<{ email: string; kind: "invite" | "reset" }> => {
    await authorizeTarget(userId);
    const email = await usersService.assertStaffEmail(userId);
    const [u] = await db
      .select({ role: users.role, passwordSet: users.passwordSet })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!u?.passwordSet) {
      await sendStaffSetupLink({ email, role: u?.role ?? "member" });
      return { email, kind: "invite" };
    }
    await getAuthD1().api.sendVerificationOTP({ body: { email, type: "forget-password" } });
    return { email, kind: "reset" };
  });
}

// createInvitation issues a fresh invitation row: it extends the expiry, or makes the first one for an account with none.
export async function resendInvite(userId: string, organizationId: string): Promise<ActionResult<{ email: string }>> {
  return staffAction(INVITATION_CREATE, async () => {
    const [u] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
    if (!u?.email) throw new ValidationError("This user has no email address to send an invite to.");
    // The invite carries the org role, not users.role (always "member" for staff).
    const [m] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, organizationId), eq(member.userId, u.id)))
      .limit(1);
    const role = m?.role ?? "member";
    await requirePermissionIn(organizationId, INVITE_PERMS);
    // The reply carries the account's email, so the organization must already know this person.
    const [known] = m
      ? [m]
      : await db
          .select({ role: invitation.role })
          .from(invitation)
          .where(and(eq(invitation.organizationId, organizationId), eq(invitation.email, u.email.toLowerCase())))
          .limit(1);
    if (!known) throw new ValidationError("This person hasn't been invited to this organization.");
    await requireCanAssignRole(organizationId, role);
    // BA re-issues a pending invitation with its own role, so check that role before it runs.
    const [pending] = await db
      .select({ role: invitation.role })
      .from(invitation)
      .where(and(eq(invitation.organizationId, organizationId), eq(invitation.email, u.email.toLowerCase()), eq(invitation.status, "pending")))
      .limit(1);
    if (pending?.role) await requireCanAssignRole(organizationId, pending.role);
    const issued = await authApi(async () =>
      getAuthD1().api.createInvitation({
        body: { email: u.email!, role: role as "member", organizationId, resend: true },
        headers: await headers(),
      }),
    );
    // The mail must name the role BA actually issued.
    await requireCanAssignRole(organizationId, issued.role);
    await sendStaffInviteLink({ email: u.email, role: issued.role, invitationId: issued.id });
    return { email: u.email };
  });
}

export async function cancelInvitation(invitationId: string): Promise<ActionResult> {
  return staffAction(INVITATION_CANCEL, async () => {
    await getAuthD1().api.cancelInvitation({ body: { invitationId }, headers: await headers() });
  });
}

// The invitation permission is the org-level gate. `user:*` is a platform-admin permission no org role
// holds; createUser then runs from this trusted action without headers, which skips its caller check.
const INVITE: StaffActionOpts = INVITATION_CREATE;

export async function inviteUserAction(input: { email: string; name: string; role: string }): Promise<ActionResult> {
  return staffAction(INVITE, async () => {
    // Nothing sets activeOrganizationId at sign-in (the switcher only fires with
    // 2+ orgs), so fall back to the inviter's first direct membership — the same
    // org OrgSwitcher shows as active when none is set, and a direct member row
    // is what createInvitation requires.
    const session = await getSession();
    const organizationId =
      session?.session.activeOrganizationId ?? (await getMemberOrganizations(db, session?.user.id ?? null))[0]?.id;
    if (!organizationId) throw new ValidationError("You aren't a member of any organization.");
    if (!(await getRoleOptionsD1(db, await visible(), organizationId)).some((o) => o.value === input.role)) {
      throw new ValidationError("Unknown role.");
    }
    await requirePermissionIn(organizationId, INVITE_PERMS);
    await requireOwnerToGrant(organizationId, input.role);
    await requireCanAssignRole(organizationId, input.role);
    try {
      await inviteUser({ email: input.email, name: input.name, role: input.role, organizationId });
    } catch (e) {
      if (e instanceof StaffInviteError) throw new ValidationError(e.message);
      throw e;
    }
  });
}

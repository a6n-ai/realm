// The users service as the app calls it: PG `usersService` method names and argument order, with the db, the signed-in user and every
// effect (password hashing, audit, assignable-staff cache, customer-group sync) bound here.
// Self-service calls (profile, preferences, PIN, password, own phone, closing the account) act only on the signed-in user: naming anyone
// else reads as not found. Staff calls (status, soft delete, contact of another user, invite checks) need a staff role here and the target
// must be one the caller can manage (checked in the service); the finer per-target role check (who may grant what) stays in the member actions.
import { AuthError, ForbiddenError, NotFoundError } from "@foundry/commons";
import { hashPassword, verifyPassword } from "@foundry/auth";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { syncGroupsForUser } from "@/lib/customer-groups/group-lists.d1";
import { relayRpc } from "@/lib/relay/client";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { isStaffRole } from "@/lib/roles";
import * as u from "@/lib/services/users.service.d1";
import { deleteMyAccount as deleteMyAccountD1 } from "@/lib/account/actions.d1";
import { getDefaultCountrySettingD1 } from "@/lib/settings/settings.d1";
import { invalidateAssignableStaff } from "@/lib/staff/staff-cache";

export { ContactTakenError } from "@/lib/services/users.service.d1";

async function me() {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  return session;
}
const deps = (by: string | null): u.UserDeps => ({
  hashPassword,
  verifyPassword,
  phoneCountry: async () => (await getDefaultCountrySettingD1(db)) ?? "CA",
  audit: (e) => recordAuditD1(db, { ...e, createdBy: by }),
  authEvent: (e) => recordAuditD1(db, { entity: "auth", entityPublicId: e.userId, operation: e.operation as never, changes: e.changes, createdBy: e.userId }),
  staffChanged: invalidateAssignableStaff,
  syncGroups: (id) => syncGroupsForUser(db, relayRpc, id),
  onEffectError: (err, what) => console.error("user effect failed", what, err),
});
/** The signed-in user's own id, refusing a call that names anyone else. */
async function self(userId: string): Promise<{ id: string; d: u.UserDeps }> {
  const { user } = await me();
  if (user.id !== userId) throw new NotFoundError("Account not found");
  return { id: user.id, d: deps(user.id) };
}
async function staff(): Promise<{ actor: u.StaffActor; d: u.UserDeps }> {
  const session = await me();
  if (!isStaffRole(session.user.role)) throw new ForbiddenError("Staff only");
  return { actor: { userId: session.user.id, visible: await resolveSessionVisibleOrgIds(session) }, d: deps(session.user.id) };
}

export const usersService = {
  /** The signed-in user's own row, without the PIN hash. Other users are read through the customers and members services. */
  read: async (userId: string) => {
    const { id } = await self(userId);
    const [row] = await db.select().from(s.users).where(eq(s.users.id, id)).limit(1);
    if (!row) throw new NotFoundError("Account not found");
    const { pinHash: _pinHash, ...rest } = row;
    return rest;
  },
  updateProfile: async (userId: string, input: Parameters<typeof u.updateProfile>[3]) => { const w = await self(userId); return u.updateProfile(db, w.d, w.id, input); },
  updatePreferences: async (userId: string, input: Parameters<typeof u.updatePreferences>[3]) => { const w = await self(userId); return u.updatePreferences(db, w.d, w.id, input); },
  setPin: async (userId: string, currentPassword: string, newPin: string) => { const w = await self(userId); return u.setPin(db, w.d, w.id, currentPassword, newPin); },
  removePin: async (userId: string, currentPassword: string) => { const w = await self(userId); return u.removePin(db, w.d, w.id, currentPassword); },
  verifyPin: async (userId: string, pin: string) => { const w = await self(userId); return u.verifyPin(db, w.d, w.id, pin); },
  hasPin: async (userId: string) => u.hasPin(db, (await self(userId)).id),
  setOwnPassword: async (userId: string, newPassword: string) => { const w = await self(userId); return u.setOwnPassword(db, w.d, w.id, newPassword); },
  hasPassword: async (userId: string) => u.hasPassword(db, (await self(userId)).id),
  verifyAccountPassword: async (userId: string, plain: string) => { const w = await self(userId); return u.verifyAccountPassword(db, w.d, w.id, plain); },
  /** A person changes their own phone; staff change another user's (with the name-clash and remove-phone options only staff may use). */
  updateContact: async (userId: string, input: { phone?: string; email?: string }, opts: { nameClash?: boolean; removePhone?: boolean } = {}) => {
    const { user } = await me();
    if (user.id === userId) return u.updateContact(db, deps(user.id), { kind: "self", userId }, userId, input);
    const w = await staff();
    return u.updateContact(db, w.d, { kind: "staff", ...w.actor, nameClash: opts.nameClash, removePhone: opts.removePhone }, userId, input);
  },
  /** Closing your own account tombstones it; staff close another user's. */
  /** Closes the signed-in user's own account: password check, then the tombstone and the confirmation notice in one batch. */
  deleteMyAccount: async (input: { password: string }) => {
    const { user } = await me();
    return deleteMyAccountD1(db, deps(user.id), user.id, input);
  },
  softDelete: async (userId: string) => {
    const { user } = await me();
    if (user.id === userId) return u.softDeleteSelf(db, deps(user.id), userId);
    const w = await staff();
    return u.softDelete(db, w.d, w.actor, userId);
  },
  setStatus: async (userId: string, status: "active" | "inactive" | "suspended") => { const w = await staff(); return u.setStatus(db, w.d, w.actor, userId, status); },
  revokeSessions: async (userId: string) => { const w = await staff(); return u.revokeSessions(db, w.actor, userId); },
  markPasswordUnset: async (userId: string) => { const w = await staff(); return u.markPasswordUnset(db, w.d, w.actor, userId); },
  assertStaffEmail: async (userId: string) => { const w = await staff(); return u.assertStaffEmail(db, w.actor, userId); },
};

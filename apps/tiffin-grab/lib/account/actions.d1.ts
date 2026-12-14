// D1 sibling of account/actions.ts: the customer's own account writes. `self` is the signed-in customer's id from the session
// (requireCustomer / requireAccountUser stay in the action wrapper); nothing here takes a user id from input.
import { NotFoundError, ValidationError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { noticeStatementsD1, type StreamFor } from "@/lib/notifications/enqueue.d1";
import { isCustomerRole } from "@/lib/roles";
import { removePin, setPin, softDeleteSelf, updateContact, updatePreferences, updateProfile, verifyAccountPassword, type UserDeps } from "@/lib/services/users.service.d1";

async function customer(db: Db, self: string) {
  const [u] = await db.select({ id: s.users.id, email: s.users.email, role: s.users.role }).from(s.users).where(eq(s.users.id, self)).limit(1);
  if (!u || !isCustomerRole(u.role)) throw new NotFoundError("Account not found");
  return u;
}

/** Phone only: email changes through the OTP change-email flow, or any signed-in session could swap the login identity with no code. */
export async function updateMyContact(db: Db, d: UserDeps, self: string, input: { phone: string }): Promise<void> {
  await customer(db, self);
  await updateContact(db, d, { kind: "self", userId: self }, self, { phone: input.phone });
}

export async function updateMyPreferences(db: Db, d: UserDeps, self: string, input: Parameters<typeof updatePreferences>[3]): Promise<void> {
  await customer(db, self);
  await updatePreferences(db, d, self, input);
}

export async function updateMyProfile(db: Db, d: UserDeps, self: string, input: { name?: string; username?: string }): Promise<void> {
  await customer(db, self);
  await updateProfile(db, d, self, input);
}

export async function setMyPin(db: Db, d: UserDeps, self: string, currentPassword: string, newPin: string): Promise<void> {
  await customer(db, self);
  await setPin(db, d, self, currentPassword, newPin);
}

export async function removeMyPin(db: Db, d: UserDeps, self: string, currentPassword: string): Promise<void> {
  await customer(db, self);
  await removePin(db, d, self, currentPassword);
}

/**
 * Soft delete (contact anonymized, sessions revoked), never hard delete: business history is preserved. The confirmation notice carries
 * the address the customer had and rides the same batch as the tombstone, so the account is never closed without it (or the reverse).
 */
export async function deleteMyAccount(db: Db, d: UserDeps, self: string, input: { password: string }, o: { streamFor?: StreamFor } = {}): Promise<{ error?: string }> {
  const u = await customer(db, self);
  if (!(await verifyAccountPassword(db, d, self, input.password))) return { error: "Incorrect password" };
  if (!u.email) throw new ValidationError("This account has no email address");
  const notice = await noticeStatementsD1(db, {
    event: "account_deletion_confirm", recipientId: self, recipientEmail: u.email, title: "Your account was deleted",
    body: "Your TiffinGrab account has been deleted.", dedupeKey: `account_deletion_confirm:${self}`,
  }, { now: d.now, streamFor: o.streamFor });
  await softDeleteSelf(db, d, self, notice as never);
  return {};
}

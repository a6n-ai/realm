// D1 sibling of users.service.ts. The PG entity base (audit, session actor) is replaced by explicit actors:
// - `self` is the signed-in user's own id (the caller resolves it from the session, never from input) for the self-service writes;
// - a StaffActor (with the organizations it may see) for everything done to someone else's account. A user outside `visible` reads
//   as not found, and a contact held by such a user is never named.
// Passwords, the phone country and the side effects (audit, caches, group sync) are injected: they are not the database's.
import { AuthError, NotFoundError, ValidationError, pinSchema } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import type { Country as CountryCode } from "react-phone-number-input";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { commit, guard, type AuditHook, type Stmt } from "@/lib/menu/batch.d1";
import { isCustomerRole, isStaffRole } from "@/lib/roles";
import { parseEmail, parsePhone } from "@/lib/services/contact";
import { pickUserWritable } from "@/lib/services/users-writable";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export type StaffActor = { userId: string; visible: Visible };
export type UserDeps = {
  hashPassword(plain: string): Promise<string>;
  verifyPassword(plain: string, hash: string): Promise<boolean>;
  phoneCountry(): Promise<CountryCode>;
  now?: number;
  audit?: AuditHook;
  /** Sign-in events of the PIN check ("login" / "login_failed"). */
  authEvent?: (e: { userId: string; operation: "login" | "login_failed"; changes: Record<string, unknown> }) => Promise<void>;
  /** After a change that moves the assignable-staff list. */
  staffChanged?: () => Promise<void>;
  /** Customer-group send lists mirror notifyEmail/email/status. */
  syncGroups?: (userId: string) => Promise<void>;
  onEffectError?: (err: unknown, what: string) => void;
};

export class ContactTakenError extends ValidationError {
  constructor(message: string, readonly holder: { publicId: string; role: string }) {
    super(message);
  }
}

const newAccountId = makePublicId("acc");
const REDACT = new Set(["pinHash", "password"]);
const redact = (patch: Record<string, unknown>) => Object.fromEntries(Object.entries(patch).filter(([k]) => k !== "pinAttempts").map(([k, v]) => [k, REDACT.has(k) ? "[redacted]" : v]));
const nowOf = (d: UserDeps) => d.now ?? Date.now();
const isUnique = (e: unknown, what: string) => [e, (e as { cause?: unknown })?.cause].some((x) => new RegExp(`UNIQUE constraint failed: ${what}`, "i").test(String((x as Error)?.message ?? x ?? "")));
const safely = async (d: UserDeps, what: string, fn?: () => Promise<void> | void) => {
  try { await fn?.(); } catch (err) { d.onEffectError?.(err, what); }
};

const loadUser = async (db: Db, id: string) => (await db.select().from(s.users).where(eq(s.users.id, id)).limit(1))[0];

/** Fails closed: someone outside the actor's organizations reads exactly like a missing user. */
async function visibleUser(db: Db, actor: StaffActor, id: string) {
  if (noVisibleOrgs(actor.visible)) throw new NotFoundError("User not found");
  const [row] = await db.select().from(s.users).where(and(eq(s.users.id, id), customerVisible(sql`${s.users.id}`, actor.visible))).limit(1);
  if (!row) throw new NotFoundError("User not found");
  return row;
}

/**
 * For writes that reach the whole account (profile, status, sessions, contact, delete). `visibleUser` only proves the person is a customer
 * or member of one of the actor's clients; the write itself lands on every client they belong to. So someone who is also a member of a client
 * outside `visible`, or a platform admin, is out of reach (reads as not found), whoever the actor is.
 */
async function manageableUser(db: Db, actor: StaffActor, id: string) {
  const row = await visibleUser(db, actor, id);
  if (actor.visible === "all") return row;
  if (row.platformRole === "super_admin") throw new NotFoundError("User not found");
  const orgs = sql.join((actor.visible as string[]).map((o) => sql`${o}`), sql`, `);
  const [outside] = await db.all<{ x: number }>(sql`
    SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM member WHERE user_id = ${id} AND organization_id NOT IN (${orgs}))
      OR EXISTS (SELECT 1 FROM orders WHERE user_id = ${id} AND (organization_id IS NULL OR organization_id NOT IN (${orgs})))`);
  if (outside) throw new NotFoundError("User not found");
  return row;
}

async function write(db: Db, d: UserDeps, id: string, patch: Record<string, unknown>, extra: Stmt[] = [], opts: { guardSql?: string; guardParams?: unknown[] } = {}) {
  const stmts: Stmt[] = [
    guard(opts.guardSql ?? "EXISTS (SELECT 1 FROM users WHERE id = ?)", opts.guardParams ?? [id]),
    ...(Object.keys(patch).length ? [db.update(s.users).set({ ...patch, updatedAt: nowOf(d) } as never).where(eq(s.users.id, id))] : []),
    ...extra,
  ];
  await commit(db, stmts, () => new ValidationError("This account just changed. Reload it and try again."));
  const row = (await loadUser(db, id))!;
  if (Object.keys(patch).length) await safely(d, "audit", () => d.audit?.({ entity: "users", entityPublicId: id, operation: "update", changes: redact(patch) }));
  return row;
}

export async function updateUser(db: Db, d: UserDeps, actor: StaffActor, id: string, patch: Record<string, unknown>) {
  await manageableUser(db, actor, id);
  const row = await write(db, d, id, { ...pickUserWritable(patch), updatedBy: actor.userId });
  await safely(d, "staff", d.staffChanged);
  return row;
}

/** Clears passwordSet so the dashboard routes the invitee to /set-password; outside the writable whitelist on purpose. */
export async function markPasswordUnset(db: Db, d: UserDeps, actor: StaffActor, id: string): Promise<void> {
  await manageableUser(db, actor, id);
  await write(db, d, id, { passwordSet: false, updatedBy: actor.userId });
}

/**
 * Changes the status; anything but `active` revokes every session IN THE SAME BATCH, so a suspension never leaves a live session
 * (the login gate only runs when a session is created).
 */
export async function setStatus(db: Db, d: UserDeps, actor: StaffActor, id: string, status: "active" | "inactive" | "suspended") {
  await manageableUser(db, actor, id);
  const row = await write(db, d, id, { status, updatedBy: actor.userId }, status === "active" ? [] : [db.delete(s.session).where(eq(s.session.userId, id))]);
  await safely(d, "staff", d.staffChanged);
  return row;
}

export async function revokeSessions(db: Db, actor: StaffActor, id: string): Promise<void> {
  await manageableUser(db, actor, id);
  await db.delete(s.session).where(eq(s.session.userId, id));
}

/** What signs someone in or acts for them without a password: a deleted account keeps none of it, so making it active again revives nothing. */
const accessOf = (db: Db, id: string): Stmt[] => [
  db.delete(s.session).where(eq(s.session.userId, id)),
  db.delete(s.whatsappCodes).where(eq(s.whatsappCodes.userId, id)),
  db.delete(s.whatsappLinks).where(eq(s.whatsappLinks.userId, id)),
];

/**
 * Soft delete: sessions and the WhatsApp connection revoked, status `deleted` and the contact tombstoned in one batch (the email is
 * NOT NULL, so it becomes a unique `.invalid` address that frees the real one). Business rows are kept.
 */
export async function softDelete(db: Db, d: UserDeps, actor: StaffActor, id: string) {
  await manageableUser(db, actor, id);
  const row = await write(db, d, id, { status: "deleted", email: `deleted-${id}@deleted.invalid`, phone: null, updatedBy: actor.userId }, accessOf(db, id));
  await safely(d, "groups", () => d.syncGroups?.(id));
  await safely(d, "staff", d.staffChanged);
  return row;
}

/** The signed-in user closes their own account. `extra` (the confirmation notice) rides the same batch as the tombstone and the revokes. */
export async function softDeleteSelf(db: Db, d: UserDeps, self: string, extra: Stmt[] = []) {
  const row = await write(db, d, self, { status: "deleted", email: `deleted-${self}@deleted.invalid`, phone: null, updatedBy: self }, [...accessOf(db, self), ...extra]);
  await safely(d, "groups", () => d.syncGroups?.(self));
  return row;
}

export async function verifyAccountPassword(db: Db, d: UserDeps, self: string, plain: string): Promise<boolean> {
  const [acct] = await db.select({ password: s.account.password }).from(s.account).where(and(eq(s.account.userId, self), eq(s.account.providerId, "credential"))).limit(1);
  return acct?.password ? d.verifyPassword(plain, acct.password) : false;
}

/** Who may change a contact: the user on their own account, or staff on an account they can see (`nameClash` / `removePhone`: the admin screen only). */
export type ContactActor = { kind: "self"; userId: string } | (StaffActor & { kind: "staff"; nameClash?: boolean; removePhone?: boolean });

async function assertFree(db: Db, actor: ContactActor, id: string, field: "phone" | "email", value: string) {
  const col = field === "phone" ? s.users.phone : s.users.email;
  const visibleToActor = actor.kind === "staff" && actor.nameClash ? customerVisible(sql`${s.users.id}`, actor.visible) : sql`0`;
  const [clash] = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, phone: s.users.phone, role: s.users.role, seen: sql<number>`${visibleToActor}` })
    .from(s.users).where(and(eq(col, value), ne(s.users.id, id))).limit(1);
  if (!clash) return;
  // Self-service and checkout must not learn who holds a contact; staff learn it only for an account they could open themselves.
  if (!clash.seen) throw new ValidationError(`That ${field} is already in use`);
  throw new ContactTakenError(`That ${field} is already in use by ${[clash.name, clash.email ?? clash.phone, clash.id].filter(Boolean).join(" · ")}`, { publicId: clash.id, role: clash.role });
}

/** A staff member moves only the pending invites of their own clients; the person's own change moves them all. */
const invitationScope = (actor: ContactActor): SQL => (actor.kind === "staff" && actor.visible !== "all" ? inArray(s.invitation.organizationId, actor.visible) : sql`1 = 1`);

export async function updateContact(db: Db, d: UserDeps, actor: ContactActor, id: string, input: { phone?: string; email?: string }) {
  const current = actor.kind === "self" ? (actor.userId === id ? await loadUser(db, id) : undefined) : await manageableUser(db, actor, id);
  if (!current) throw new ValidationError("User not found");
  const patch: { phone?: string | null; email?: string | null; emailVerified?: boolean } = {};
  if (input.phone !== undefined) {
    const phone = input.phone.trim();
    if (phone === "") {
      if (isCustomerRole(current.role) && !(actor.kind === "staff" && actor.removePhone)) throw new ValidationError("Phone is required for customers");
      patch.phone = null;
    } else {
      patch.phone = parsePhone(phone, await d.phoneCountry());
      await assertFree(db, actor, id, "phone", patch.phone);
    }
  }
  if (input.email !== undefined) {
    const raw = input.email.trim();
    if (raw === "") {
      if (!isCustomerRole(current.role)) throw new ValidationError("Email is required for staff");
      patch.email = null;
    } else {
      patch.email = parseEmail(raw);
      await assertFree(db, actor, id, "email", patch.email);
    }
  }
  // An address nobody has proven yet starts unverified; a pending staff invite must follow the address or it can never be accepted.
  const emailChanged = patch.email !== undefined && patch.email !== current.email;
  if (emailChanged) patch.emailVerified = false;
  const extra: Stmt[] = emailChanged && current.email && patch.email
    ? [db.update(s.invitation).set({ email: patch.email }).where(and(eq(s.invitation.email, current.email), eq(s.invitation.status, "pending"), invitationScope(actor)))]
    : [];
  let row;
  try {
    // The guard pins the row to what was validated: a concurrent contact change aborts the whole batch.
    row = await write(db, d, id, { ...patch, updatedBy: actor.userId }, extra, { guardSql: "EXISTS (SELECT 1 FROM users WHERE id = ? AND coalesce(email, '') = ? AND coalesce(phone, '') = ?)", guardParams: [id, current.email ?? "", current.phone ?? ""] });
  } catch (e) {
    // Two writers claiming the same contact: the unique index lets one win, the other reads like the pre-check.
    if (isUnique(e, "users\\.(phone|email)")) throw new ValidationError(`That ${/phone/.test(String((e as Error).message)) ? "phone" : "email"} is already in use`);
    throw e;
  }
  if (emailChanged) await safely(d, "groups", () => d.syncGroups?.(id));
  return row;
}

export async function updateProfile(db: Db, d: UserDeps, self: string, input: { name?: string | null; image?: string | null; username?: string | null }) {
  const patch: { name?: string | null; image?: string | null; username?: string | null; displayUsername?: string | null } = {};
  if (input.name !== undefined) {
    const name = (input.name ?? "").trim();
    if (name.length > 120) throw new ValidationError("Name is too long");
    patch.name = name === "" ? null : name;
  }
  if (input.image !== undefined) patch.image = input.image;
  if (input.username !== undefined) {
    const raw = (input.username ?? "").trim();
    if (raw === "") {
      patch.username = null;
      patch.displayUsername = null;
    } else {
      if (!/^[a-zA-Z0-9_.]{3,30}$/.test(raw)) throw new ValidationError("Username must be 3–30 characters: letters, numbers, _ or .");
      patch.username = raw.toLowerCase();
      patch.displayUsername = raw;
    }
  }
  try {
    return await write(db, d, self, { ...patch, updatedBy: self });
  } catch (e) {
    if (isUnique(e, "users\\.username")) throw new ValidationError("That username is already taken");
    throw e;
  }
}

export async function updatePreferences(
  db: Db, d: UserDeps, self: string,
  input: { dietaryNotes?: string | null; allergens?: string[]; deliveryNotes?: string | null; notifyEmail?: boolean; notifySms?: boolean },
) {
  const patch: { dietaryNotes?: string | null; allergens?: string | null; deliveryNotes?: string | null; notifyEmail?: boolean; notifySms?: boolean } = {};
  if (input.dietaryNotes !== undefined) {
    const t = (input.dietaryNotes ?? "").trim();
    if (t.length > 1000) throw new ValidationError("Dietary notes are too long");
    patch.dietaryNotes = t === "" ? null : t;
  }
  if (input.allergens !== undefined) {
    const cleaned = input.allergens.map((a) => a.trim()).filter((a) => a !== "");
    patch.allergens = cleaned.length ? cleaned.join(",") : null;
  }
  if (input.deliveryNotes !== undefined) {
    const t = (input.deliveryNotes ?? "").trim();
    if (t.length > 1000) throw new ValidationError("Delivery notes are too long");
    patch.deliveryNotes = t === "" ? null : t;
  }
  if (input.notifyEmail !== undefined) patch.notifyEmail = input.notifyEmail;
  if (input.notifySms !== undefined) patch.notifySms = input.notifySms;
  const row = await write(db, d, self, { ...patch, updatedBy: self });
  if (input.notifyEmail !== undefined) await safely(d, "groups", () => d.syncGroups?.(self));
  return row;
}

// The PIN backs the staff idle-lock; it must never exist on a customer row.
async function assertStaffSelf(db: Db, self: string): Promise<void> {
  const u = await loadUser(db, self);
  if (!u) throw new ValidationError("User not found");
  if (!isStaffRole(u.role)) throw new AuthError();
}

async function assertPassword(db: Db, d: UserDeps, self: string, currentPassword: string): Promise<void> {
  if (!(await verifyAccountPassword(db, d, self, currentPassword))) throw new ValidationError("Password is incorrect");
}

export async function setPin(db: Db, d: UserDeps, self: string, currentPassword: string, newPin: string) {
  const parsed = pinSchema.safeParse(newPin);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid PIN");
  await assertStaffSelf(db, self);
  await assertPassword(db, d, self, currentPassword);
  return write(db, d, self, { pinHash: await d.hashPassword(parsed.data), pinAttempts: 0, updatedBy: self });
}

export async function removePin(db: Db, d: UserDeps, self: string, currentPassword: string) {
  await assertStaffSelf(db, self);
  await assertPassword(db, d, self, currentPassword);
  return write(db, d, self, { pinHash: null, pinAttempts: 0, updatedBy: self });
}

export async function hasPin(db: Db, self: string): Promise<boolean> {
  return Boolean((await loadUser(db, self))?.pinHash);
}

/** Five wrong PINs force the password. The counter is bumped by ONE statement that reads its own result, so parallel attempts cannot lose increments. */
export async function verifyPin(db: Db, d: UserDeps, self: string, pin: string): Promise<{ ok: boolean; forcePassword?: boolean }> {
  const event = (operation: "login" | "login_failed", changes: Record<string, unknown>) => safely(d, "auth event", () => d.authEvent?.({ userId: self, operation, changes }));
  const u = await loadUser(db, self);
  if (!u?.pinHash) {
    await event("login_failed", { method: "pin" });
    return { ok: false };
  }
  if (await d.verifyPassword(pin, u.pinHash)) {
    await db.update(s.users).set({ pinAttempts: 0 }).where(eq(s.users.id, self));
    await event("login", { method: "pin" });
    return { ok: true };
  }
  const [row] = await db.update(s.users).set({ pinAttempts: sql`${s.users.pinAttempts} + 1` }).where(eq(s.users.id, self)).returning({ pinAttempts: s.users.pinAttempts });
  if ((row?.pinAttempts ?? 0) >= 5) {
    await db.update(s.users).set({ pinAttempts: 0 }).where(eq(s.users.id, self));
    await event("login_failed", { method: "pin", lockout: true });
    return { ok: false, forcePassword: true };
  }
  await event("login_failed", { method: "pin" });
  return { ok: false };
}

export async function hasPassword(db: Db, self: string): Promise<boolean> {
  const [row] = await db.select({ password: s.account.password }).from(s.account).where(and(eq(s.account.userId, self), eq(s.account.providerId, "credential"))).limit(1);
  return Boolean(row?.password);
}

/**
 * First-login flow: a signed-in user with no password of their own chooses one. "Already chosen" is passwordSet AND a credential row, and
 * that test sits INSIDE the batch with the write (credential upsert + passwordSet), so two submissions cannot both replace it.
 */
export async function setOwnPassword(db: Db, d: UserDeps, self: string, newPassword: string): Promise<void> {
  const u = await loadUser(db, self);
  if (!u) throw new ValidationError("User not found");
  if (u.passwordSet && (await hasPassword(db, self))) throw new ValidationError("You already have a password. Change it from account settings.");
  const hash = await d.hashPassword(newPassword);
  const now = nowOf(d);
  const unchosen = "NOT (EXISTS (SELECT 1 FROM users WHERE id = ?1 AND password_set = 1) AND EXISTS (SELECT 1 FROM account WHERE user_id = ?1 AND provider_id = 'credential' AND password IS NOT NULL AND password <> ''))";
  await commit(db, [
    guard(unchosen, [self]),
    db.update(s.account).set({ password: hash, updatedAt: new Date(now) }).where(and(eq(s.account.userId, self), eq(s.account.providerId, "credential"))),
    {
      sql: "INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) SELECT ?1, ?2, 'credential', ?2, ?3, ?4, ?4 WHERE NOT EXISTS (SELECT 1 FROM account WHERE user_id = ?2 AND provider_id = 'credential')",
      params: [newAccountId(), self, hash, now],
    },
    db.update(s.users).set({ passwordSet: true, updatedAt: now } as never).where(eq(s.users.id, self)),
  ], () => new ValidationError("You already have a password. Change it from account settings."));
}

/** Admin-initiated reset for a staff member: delivery is the normal email OTP, no password is ever issued on their behalf. */
export async function assertStaffEmail(db: Db, actor: StaffActor, id: string): Promise<string> {
  const u = await visibleUser(db, actor, id);
  if (!isStaffRole(u.role)) throw new AuthError();
  if (!u.email) throw new ValidationError("This user has no email address to send a reset to.");
  return u.email;
}

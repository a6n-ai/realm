import { NotFoundError, ValidationError } from "@foundry/commons";
import { and, eq, or, sql } from "drizzle-orm";
import type { Country as CountryCode } from "react-phone-number-input";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCustomerRole } from "@/lib/roles";
import { chunks } from "@/lib/menu/batch.d1";
import { parseCustomerContact, requireEmail } from "@/lib/services/contact";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";
import { STAFF_ACCOUNT_MESSAGE } from "./customer-messages";

/**
 * Customer accounts a phone and an email point at. One id is the customer; two means the number is one customer's and the address
 * another's. createOrder and the staff order form both use this, so the form shows the account the order would land on.
 */
export async function matchCustomerAccounts(db: Db, phone: string, email: string): Promise<string[]> {
  const rows = await db.select({ id: s.users.id }).from(s.users).where(and(or(eq(s.users.phone, phone), eq(s.users.email, email)), eq(s.users.role, "user"))).limit(2);
  return rows.map((r) => r.id);
}

/**
 * Find-or-provision a customer (role "user") by phone; returns users.id. Two checkouts for one phone race on the unique phone index: the
 * loser's insert does nothing and it reads the winner's row. No credential row: the customer has no password until they choose one.
 */
export async function provisionCustomerByPhone(
  db: Db,
  contact: { fullName: string; phone: string; email: string; addressLine?: string; city?: string; postalCode?: string },
  createdBy: string | null,
): Promise<string> {
  const email = requireEmail(contact.email);
  const [existing] = await db.select({ id: s.users.id, role: s.users.role }).from(s.users).where(eq(s.users.phone, contact.phone)).limit(1);
  if (existing) {
    if (!isCustomerRole(existing.role)) throw new ValidationError(STAFF_ACCOUNT_MESSAGE);
    return existing.id;
  }
  const [clash] = await db.select({ id: s.users.id, role: s.users.role }).from(s.users).where(eq(s.users.email, email)).limit(1);
  if (clash) {
    if (!isCustomerRole(clash.role)) throw new ValidationError(STAFF_ACCOUNT_MESSAGE);
    throw new ValidationError("That email is already in use");
  }
  const inserted = await db.insert(s.users)
    .values({ phone: contact.phone, email, name: contact.fullName, role: "user", createdBy, addressLine: contact.addressLine, city: contact.city, postalCode: contact.postalCode } as never)
    // No target: SQLite cannot name a partial unique index here, and any clash (phone or email) must read as "someone else got there first".
    .onConflictDoNothing()
    .returning({ id: s.users.id });
  if (inserted[0]?.id) return inserted[0].id;
  const [raced] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.phone, contact.phone)).limit(1);
  if (!raced) throw new ValidationError("That email is already in use");
  return raced.id;
}

/**
 * Subscribe's email step: the customer exists before checkout so the email OTP (which never creates users) can sign them in. Unverified
 * and without a credential until that OTP proves the email. False when the email already has an account.
 */
export async function provisionCustomerByEmail(db: Db, contact: { fullName: string; email: string }): Promise<boolean> {
  const inserted = await db.insert(s.users).values({ email: contact.email, name: contact.fullName, role: "user" } as never).onConflictDoNothing({ target: s.users.email }).returning({ id: s.users.id });
  return inserted.length > 0;
}

// ---- the rest of customers.service.ts (identity, invites, lookups) ----
// Not ported: the list page, the dashboard and the wallet/address/payment timelines (read-only Postgres SQL over joined aggregates: lib/analytics
// and the customer detail loaders need their own D1 queries), and the PG entity plumbing around them.

export const CUSTOMER_INVITATION_EVENT = "customer_invitation";

/** What the PG service called out to: Better Auth mail, the invite link, Relay suppressions and the app origin. */
export type CustomerDeps = {
  phoneCountry(): Promise<CountryCode>;
  sendVerificationEmail(email: string, callbackURL: string): Promise<void>;
  sendInviteLink(email: string): Promise<void>;
  inviteUrl(email: string): Promise<string>;
  origin(): string;
  /** Addresses Relay will not mail (all-stream suppressions). */
  suppressed?(emails: string[]): Promise<Set<string>>;
};

/**
 * A customer the actor may touch: tied to a visible organization (an order or a membership), or tied to none at all (a customer just
 * created with no order yet). One tied to an organization they cannot see is never named, searched or mailed.
 */
const reachable = (visible: Visible) =>
  sql`(${customerVisible(sql`u.id`, visible)} or (not exists (select 1 from orders uo where uo.user_id = u.id) and not exists (select 1 from member um where um.user_id = u.id)))`;

/**
 * Customer-only creation (no order). Idempotent by phone for a customer the actor can reach. A phone held by someone tied to another client is
 * refused without a hint who: returning their id would hand out an account the actor may not open. `createdBy` is the signed-in staff member.
 */
export async function createCustomer(db: Db, deps: CustomerDeps, createdBy: string | null, visible: Visible, contact: { fullName: string; phone: string; email: string }): Promise<{ publicId: string }> {
  const { phone, email } = parseCustomerContact(contact, await deps.phoneCountry());
  const [held] = await db.all<{ ok: number }>(sql`select ${reachable(visible)} as ok from users u where u.phone = ${phone} limit 1`);
  if (held && !held.ok) throw new ValidationError("That phone is already in use");
  return { publicId: await provisionCustomerByPhone(db, { fullName: contact.fullName, phone, email }, createdBy) };
}

async function customerRow(db: Db, visible: Visible, email: string) {
  if (noVisibleOrgs(visible)) throw new NotFoundError("Customer not found");
  const [u] = await db.all<{ role: string; password: string | null }>(sql`select u.role as role, (select a.password from account a where a.user_id = u.id and a.provider_id = 'credential') as password from users u where u.email = ${email.toLowerCase()} and ${reachable(visible)} limit 1`);
  if (!u) throw new NotFoundError("Customer not found");
  return u;
}

/** Mail the "set your password" verification link. Throws, so a resend button surfaces the failure. */
export async function sendAccountSetupEmail(db: Db, deps: CustomerDeps, visible: Visible, email: string): Promise<void> {
  const u = await customerRow(db, visible, email);
  if (u.password) throw new ValidationError("This customer already has a password set");
  await deps.sendVerificationEmail(email, `${deps.origin()}/set-password`);
}

/** Customer accounts only: the customers page must never mint a sign-in link for a staff account. */
async function assertCustomerEmail(db: Db, visible: Visible, email: string): Promise<void> {
  const u = await customerRow(db, visible, email);
  if (!isCustomerRole(u.role)) throw new ValidationError("This email belongs to a staff account");
}

export async function sendCustomerInvite(db: Db, deps: CustomerDeps, visible: Visible, email: string): Promise<void> {
  await assertCustomerEmail(db, visible, email);
  await deps.sendInviteLink(email);
}

export async function customerInviteUrl(db: Db, deps: CustomerDeps, visible: Visible, email: string): Promise<string> {
  await assertCustomerEmail(db, visible, email);
  return deps.inviteUrl(email);
}

/**
 * "Pending" = an active customer account that has never used its email and has no invite queued or sent (a failed send counts as not
 * sent). Pressing "Invite all pending" twice never mails anyone twice. Relay's suppressions drop out through `deps.suppressed`.
 */
async function pendingEmails(db: Db, deps: CustomerDeps, visible: Visible): Promise<string[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db.all<{ email: string }>(sql`select u.email as email from users u
    where u.role = 'user' and u.status = 'active' and u.email_verified = 0 and u.email is not null and ${reachable(visible)}
      and not exists (select 1 from relay_outbox r where r.event = ${CUSTOMER_INVITATION_EVENT} and r.recipient_email = u.email and r.status <> 'failed')`);
  const emails = rows.map((r) => r.email);
  if (!deps.suppressed || !emails.length) return emails;
  const blocked = new Set<string>();
  for (const part of chunks(emails, 500)) for (const e of await deps.suppressed(part)) blocked.add(e);
  return emails.filter((e) => !blocked.has(e.trim().toLowerCase()));
}

export async function countPendingInvites(db: Db, deps: CustomerDeps, visible: Visible): Promise<number> {
  return (await pendingEmails(db, deps, visible)).length;
}

/** One-off bulk invite, sequential on purpose (SES shares ~14/s across apps). A failure is counted and skipped, never stops the rest. */
export async function invitePendingCustomers(db: Db, deps: CustomerDeps, visible: Visible): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const email of await pendingEmails(db, deps, visible)) {
    try {
      await deps.sendInviteLink(email);
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}

/** Raw equality against the stored canonical values (E.164 phone, lowercased email). A customer tied to a hidden client is not found. */
export async function findExistingByContact(db: Db, visible: Visible, phone: string | null, email?: string | null) {
  const conds = [phone ? sql`u.phone = ${phone}` : null, email ? sql`u.email = ${email.toLowerCase()}` : null].filter((c): c is ReturnType<typeof sql> => c != null);
  if (!conds.length || noVisibleOrgs(visible)) return null;
  const [row] = await db.all<{ id: string; name: string | null }>(sql`select u.id as id, u.name as name from users u where u.role = 'user' and (${sql.join(conds, sql` or `)}) and ${reachable(visible)} limit 1`);
  return row ? { publicId: row.id, fullName: row.name ?? "Customer" } : null;
}

/** Staff typeahead by name, phone or email fragment; never returns a customer tied to an organization the actor cannot see. Empty under 2 characters. */
export async function searchCustomers(db: Db, visible: Visible, query: string) {
  const q = query.trim();
  if (q.length < 2 || noVisibleOrgs(visible)) return [];
  const words = q.split(/\s+/).map((w) => `%${w.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const each = words.map((w) => sql`(lower(u.name) like ${w} escape '\\' or lower(u.phone) like ${w} escape '\\' or lower(u.email) like ${w} escape '\\')`);
  return db.all<{ publicId: string; fullName: string | null; phone: string | null; email: string | null }>(
    sql`select u.id as publicId, u.name as fullName, u.phone as phone, u.email as email from users u where u.role = 'user' and ${sql.join(each, sql` and `)} and ${reachable(visible)} order by u.name limit 8`,
  );
}


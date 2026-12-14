import { ValidationError } from "@foundry/commons";
import { and, eq, or } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCustomerRole } from "@/lib/roles";
import { requireEmail } from "@/lib/services/contact";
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

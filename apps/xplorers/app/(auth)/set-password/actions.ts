"use server";

import { eq, and, sql } from "drizzle-orm";
import { passwordSchema } from "@foundry/commons";
import { hashPassword } from "@foundry/auth";
import { db } from "@/db/d1/client";
import { atomic, guard, retryOnConflict } from "@/db/d1/atomic";
import { account, users } from "@/db/d1/schema";
import { getSession } from "@/lib/auth/session";

export async function setInitialPassword(newPassword: string): Promise<{ ok: true } | { error: string }> {
  const session = await getSession();
  if (!session?.user) return { error: "Your session has expired. Please sign in again." };
  const parsed = passwordSchema.safeParse(newPassword);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid password" };

  const [u] = await db
    .select({ id: users.id, passwordSet: users.passwordSet })
    .from(users)
    .where(eq(users.publicId, session.user.id))
    .limit(1);
  if (!u) return { error: "Your session has expired. Please sign in again." };

  if (u.passwordSet) {
    const [acct] = await db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, u.id), eq(account.providerId, "credential")))
      .limit(1);
    if (acct) return { error: "You already have a password. Change it from account settings." };
  }

  const hash = await hashPassword(parsed.data);
  // The guard keeps a double submit from writing two password accounts.
  await retryOnConflict(async () => {
    const [acct] = await db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, u.id), eq(account.providerId, "credential")))
      .limit(1);
    await atomic([
      ...(acct
        ? [db.update(account).set({ password: hash }).where(eq(account.id, acct.id))]
        : [
            guard(sql`not exists (select 1 from ${account} where ${and(eq(account.userId, u.id), eq(account.providerId, "credential"))})`),
            db.insert(account).values({ accountId: u.id, providerId: "credential", userId: u.id, password: hash }),
          ]),
      db.update(users).set({ passwordSet: true }).where(eq(users.id, u.id)),
    ]);
  });

  return { ok: true };
}

import { and, eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { account, users } from "@/db/d1/schema";

/** Whether this user has Google sign-in linked, for the Security screens' Connect / Disconnect. */
export async function hasGoogleLinked(publicId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .innerJoin(users, eq(users.id, account.userId))
    .where(and(eq(users.publicId, publicId), eq(account.providerId, "google")))
    .limit(1);
  return Boolean(row);
}

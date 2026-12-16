import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export async function hasGoogleLinked(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: s.account.id })
    .from(s.account)
    .where(and(eq(s.account.userId, userId), eq(s.account.providerId, "google")))
    .limit(1);
  return Boolean(row);
}

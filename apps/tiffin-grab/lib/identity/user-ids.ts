import { cache } from "@/lib/runtime/request-cache";
import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { db } from "@/db/client";
import { users } from "@/db/schema";

// Audit columns are bigint; session.user.id is the public_id (usr_…). Null when there is no such user.
export const userIdByPublicId = cache(async (publicId: string): Promise<bigint | null> => {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, publicId)).limit(1);
  return row?.id ?? null;
});

export async function emailByPublicId(publicId: string): Promise<string | null> {
  const [row] = await db.select({ email: users.email }).from(users).where(eq(users.publicId, publicId));
  return row?.email ?? null;
}

export async function requireUserId(publicId: string): Promise<bigint> {
  const id = await userIdByPublicId(publicId);
  if (id == null) throw new ValidationError("User not found");
  return id;
}

export async function resolveUserId(
  tx: { select: typeof db.select },
  publicId: string | null | undefined,
): Promise<bigint | null> {
  if (!publicId) return null;
  const [row] = await tx.select({ id: users.id }).from(users).where(eq(users.publicId, publicId)).limit(1);
  return row?.id ?? null;
}

export async function systemUserId(): Promise<bigint | null> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.isSystem, true)).limit(1);
  return row?.id ?? null;
}

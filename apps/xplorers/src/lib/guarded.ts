import { eq } from "drizzle-orm";
import { Role } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { users } from "@/db/d1/schema";
import { requireAdmin, requirePermission } from "@/lib/auth/guards";
import { landingPathFor } from "@/lib/auth/landing";
import { getSession } from "@/lib/auth/session";
import { redirect } from "@/lib/web/navigation";

/** A server function is a public endpoint. TanStack only strips server code from one written out in full, so this is a call
 * inside the handler, not a wrapper; src/__tests__/server-fns.test.ts enforces it. */
export async function guard(permission: Record<string, string[]>): Promise<void> {
  await requirePermission(permission);
}

/** For the money areas whose Next layout called requireAdmin: the role, not a permission, is the rule there. */
export async function guardAdmin(): Promise<void> {
  await requireAdmin();
}

async function readAccount(publicId: string) {
  const [row] = await db
    .select({ id: users.id, name: users.name, status: users.status, passwordSet: users.passwordSet })
    .from(users)
    .where(eq(users.publicId, publicId))
    .limit(1);
  if (!row) redirect("/login");
  if (row.status !== "active") redirect("/login?suspended=1");
  return row;
}

/** Not a page permission: each page still checks its own. Same checks, same order, as the dashboard layout. */
export async function staffSession() {
  const session = await getSession();
  if (!session?.user) redirect("/login");
  if (session.user.role === Role.USER) redirect("/me");
  if (session.user.role !== Role.ADMIN && session.user.role !== Role.MEMBER) redirect("/no-access");
  const user = await readAccount(session.user.id);
  if (!user.passwordSet) redirect("/set-password");
  return { session, user };
}

/** Each page still scopes its data to this user. The /me layout's welcome redirects are not repeated here. */
export async function customerSession() {
  const session = await getSession();
  if (!session?.user) redirect("/login?callbackUrl=/me");
  const home = landingPathFor(session.user.role);
  if (home !== "/me") redirect(home);
  if (session.user.role !== Role.USER) redirect("/no-access");
  const user = await readAccount(session.user.id);
  return { session, user };
}

/** The reason says why no permission is safe. */
export function publicAccess(reason: string): void {
  if (!reason.trim()) throw new Error("publicAccess needs a reason");
}

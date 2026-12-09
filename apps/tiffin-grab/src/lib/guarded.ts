import { redirect } from "@/lib/web/navigation";
import { customerGate } from "@/lib/account/customer-gate";
import { readUserRow, requireActiveUser } from "@/lib/account/current-user";
import { requirePagePermission } from "@/lib/auth/guards";
import { isLocked } from "@/lib/auth/lock";
import { getOrgAccess } from "@/lib/auth/org-access";
import { getSession } from "@/lib/auth/session";
import { isCustomerRole } from "@/lib/roles";

/** A server function is a public endpoint. TanStack only strips server code from one written out in full, so this is a call
 * inside the handler, not a wrapper; src/__tests__/server-fns.test.ts enforces it. */
export async function guard(permission: Record<string, string[]>): Promise<void> {
  await requirePagePermission(permission);
}

/** Not a page permission: each page still checks its own. */
export async function staffSession() {
  const session = await getSession();
  if (!session?.user) redirect("/login");
  if (isCustomerRole(session.user.role)) redirect("/me");
  // The user row is read alongside the org access, but judged after it, so /no-access still wins over a suspended account.
  const userRow = readUserRow(session.user.id);
  userRow.catch(() => {});
  if ((await getOrgAccess()).kind === "none") redirect("/no-access");
  const user = await requireActiveUser(session.user.id, () => userRow);
  if (!user.passwordSet) redirect("/set-password");
  if (user.pinHash && (await isLocked())) redirect("/login");
  return { session, user };
}

/** Each page still scopes its data to this user. */
export async function customerSession() {
  return customerGate();
}

/** The reason says why no permission is safe. */
export function publicAccess(reason: string): void {
  if (!reason.trim()) throw new Error("publicAccess needs a reason");
}

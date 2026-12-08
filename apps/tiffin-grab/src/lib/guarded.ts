import { redirect } from "next/navigation";
import { customerGate } from "@/lib/account/customer-gate";
import { readUserRow, requireActiveUser } from "@/lib/account/current-user";
import { requirePagePermission } from "@/lib/auth/guards";
import { isLocked } from "@/lib/auth/lock";
import { getOrgAccess } from "@/lib/auth/org-access";
import { getSession } from "@/lib/auth/session";
import { isCustomerRole } from "@/lib/roles";

/**
 * First line of every server function handler. A server function is a public endpoint, so the permission is checked
 * before the handler touches data. TanStack only strips server code from a server function written out in full,
 * so this is a call inside the handler, not a wrapper around it; src/__tests__/server-fns.test.ts enforces it.
 */
export async function guard(permission: Record<string, string[]>): Promise<void> {
  await requirePagePermission(permission);
}

/**
 * The dashboard layout's gate, as the Next layout has it: signed in, staff, a member of the active organization, active
 * account, own password set, screen not locked. It is not a page permission: each page still checks its own.
 */
export async function staffSession() {
  const session = await getSession();
  if (!session?.user) redirect("/login");
  if (isCustomerRole(session.user.role)) redirect("/me");
  if ((await getOrgAccess()).kind === "none") redirect("/no-access");
  const user = await requireActiveUser(session.user.id, readUserRow);
  if (!user.passwordSet) redirect("/set-password");
  if (user.pinHash && (await isLocked())) redirect("/login");
  return { session, user };
}

/** The /me layout's gate, as the Next layout has it. Each page still scopes its data to this user. */
export async function customerSession() {
  return customerGate();
}

/** For the few functions that need no permission: the reason says why that is safe. */
export function publicAccess(reason: string): void {
  if (!reason.trim()) throw new Error("publicAccess needs a reason");
}

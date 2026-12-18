import { redirect } from "@/lib/web/navigation";
import { requireActiveUser } from "@/lib/account/current-user.d1";
import { getSession } from "@/lib/auth/session.d1";
import { usersService } from "@/lib/services/users.service";

// For accounts that have no password yet: provisioned customers landing here from the checkout verification
// link, and staff still on a seeded credential. Anyone who has a password of their own is bounced, so this
// no-current-password screen can never be replayed as a takeover.
export async function setPasswordGate(): Promise<void> {
  const session = await getSession();
  if (!session?.user) redirect("/login");
  const user = await requireActiveUser(session.user.id);
  if (user.passwordSet && (await usersService.hasPassword(session.user.id))) redirect("/dashboard");
}

export async function noAccessGate(): Promise<{ email: string }> {
  const session = await getSession();
  if (!session?.user) redirect("/login");
  return { email: session.user.email };
}

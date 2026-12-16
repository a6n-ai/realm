import { redirect } from "@/lib/web/navigation";
import { getSession } from "@/lib/auth/session.d1";
import { isStaffRole } from "@/lib/roles";
import { currentUserId } from "@/lib/services/session-user.d1";

/** Staff can't own an order, and a staff invitee with no password yet goes via /dashboard to /set-password. Returns null when signed out. */
export async function customerFunnelUserIdD1(): Promise<string | null> {
  const session = await getSession();
  if (session?.user && isStaffRole(session.user.role)) redirect("/dashboard");
  return currentUserId();
}

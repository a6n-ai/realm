import { redirect } from "@/lib/web/navigation";
import { getSession } from "@/lib/auth/session";
import { isStaffRole } from "@/lib/roles";
import { currentUserId } from "@/lib/services/session-service";

/**
 * Staff can't own an order, and a staff invitee with no password yet goes via /dashboard to /set-password. Returns null
 * when signed out.
 */
export async function customerFunnelUserId(): Promise<bigint | null> {
  const session = await getSession();
  if (session?.user && isStaffRole(session.user.role)) redirect("/dashboard");
  return currentUserId();
}

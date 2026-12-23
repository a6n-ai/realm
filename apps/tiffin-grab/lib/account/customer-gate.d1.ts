import { redirect } from "@/lib/web/navigation";
import { readUserRow, requireActiveUser } from "@/lib/account/current-user.d1";
import { getSession } from "@/lib/auth/session.d1";
import { isCustomerRole } from "@/lib/roles";

export async function customerGate() {
  const session = await getSession();
  if (!session?.user) redirect("/login");
  if (!isCustomerRole(session.user.role)) redirect("/dashboard");
  const user = await requireActiveUser(session.user.id, readUserRow);
  return { session, user };
}

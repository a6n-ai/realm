import { roleCan } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";

/** Whether the signed-in role holds a permission, for data a page may only send to those who do. */
export async function can(permission: Parameters<typeof roleCan>[1]): Promise<boolean> {
  const session = await getSession();
  return session?.user ? roleCan(session.user.role, permission) : false;
}

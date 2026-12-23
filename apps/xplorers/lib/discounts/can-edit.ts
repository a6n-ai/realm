import { roleCan } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";

export async function canEditDiscounts(): Promise<boolean> {
  const session = await getSession();
  return session?.user ? roleCan(session.user.role, { discount: ["update"] }) : false;
}

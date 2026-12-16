import { AuthError } from "@foundry/commons";
import { getSession } from "@/lib/auth/session.d1";

/** The signed-in user (any role: the name is the PG one), or the error the caller chose. */
export async function requireCustomer(err: Error = new AuthError()) {
  const session = await getSession();
  if (!session?.user) throw err;
  return session.user;
}

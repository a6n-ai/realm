import { getSession } from "@/lib/auth/session.d1";
import { unstable_rethrow } from "@/lib/web/rethrow";

/** The session user's id (the public id is the id on D1), or null. Outside a request (tests, scripts) there is no actor to stamp. */
export async function currentUserId(): Promise<string | null> {
  try {
    return (await getSession())?.user?.id ?? null;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

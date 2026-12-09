import { getSession } from "@/lib/auth/session";
import { loadPublicSessionCards } from "@/lib/sessions/public";

/** Published sessions grouped by day, and whether the Book buttons go to booking or to login first. */
export async function sessionGroupsData(limit?: number) {
  const [{ groups }, session] = await Promise.all([loadPublicSessionCards(), getSession()]);
  return { groups: limit === undefined ? groups : groups.slice(0, limit), signedIn: Boolean(session?.user) };
}

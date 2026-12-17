import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
/** The clients the signed-in staff member can see, for page-data that takes them as an argument. */
export const visible = async () => resolveSessionVisibleOrgIds(await getSession());

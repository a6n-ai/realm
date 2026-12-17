import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { getSupportHoursD1 } from "@/lib/settings/config.d1";
import { listAssignableStaff as listAssignableStaffD1 } from "@/lib/staff/assignable-staff.d1";
/** The clients the signed-in staff member can see, for page-data that takes them as an argument. */
export const visible = async () => resolveSessionVisibleOrgIds(await getSession());
/** Active staff who can own work of the viewer's client, as `listAssignableStaff()` on Postgres. */
export const listAssignableStaff = async () => listAssignableStaffD1(db, await visible(), await requireStaffOrg().catch(() => null));
/** Reassigning needs a signed-in member who may update members. */
export const canReassign = async () => Boolean((await getSession())?.user) && can({ member: ["update"] });
export const getSupportHours = () => getSupportHoursD1(db);

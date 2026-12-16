// Who is calling, in the shapes the D1 services take: the order-access `Caller` and the staff/customer split.
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { can } from "@/lib/auth/guards.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import type { Caller } from "@/lib/orders/access.d1";
import { isStaffRole } from "@/lib/roles";
import { defaultOrgIdD1 } from "@/lib/staff/default-owner.d1";

/** Staff with order:read are staff here; everyone else signed in is a customer who may only touch their own orders. */
export async function caller(): Promise<Caller> {
  const session = await getSession();
  if (!session?.user) return { userId: null, staff: null };
  const staff = isStaffRole(session.user.role) && (await can({ order: ["read"] }));
  if (!staff) return { userId: session.user.id, staff: null };
  const [visible, defaultOrgId, canWrite] = await Promise.all([resolveSessionVisibleOrgIds(session), defaultOrgIdD1(db), can({ order: ["write"] })]);
  return { userId: session.user.id, staff: { visible, defaultOrgId: defaultOrgId ?? "", canWrite } };
}

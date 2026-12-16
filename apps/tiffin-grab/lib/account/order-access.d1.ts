import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { isStaffRole } from "@/lib/roles";
import { sees } from "@/lib/tenant/org-scope.d1";

type SessionLike = { user: { id: string; role?: string | null; platformRole?: string | null } };

/** Staff may open an order only inside their own organizations; an unscoped order is "all"-only. */
async function staffSeesOrder(session: SessionLike, order: { organizationId: string | null }): Promise<boolean> {
  if (!isStaffRole(session.user.role) || !(await can({ order: ["read"] }))) return false;
  const visible = await resolveSessionVisibleOrgIds(session as Parameters<typeof resolveSessionVisibleOrgIds>[0]);
  return visible === "all" || (order.organizationId != null && sees(visible, order.organizationId));
}

/** The activate page's order + its first payment, or null when missing or not the caller's to see (reads as missing, so ids cannot be probed). */
export async function loadActivationD1(db: Db, deploymentId: string, session: SessionLike) {
  const [order] = await db.select({
    userId: s.orders.userId,
    organizationId: s.orders.organizationId,
    id: s.orders.id,
    status: s.orders.status,
    deploymentId: s.orders.deploymentId,
    latitude: s.orders.latitude,
    longitude: s.orders.longitude,
  }).from(s.orders).where(eq(s.orders.deploymentId, deploymentId)).limit(1);
  if (!order) return null;
  const owns = order.userId != null && order.userId === session.user.id;
  if (!owns && !(await staffSeesOrder(session, order))) return null;
  const [payment] = await db.select({ publicId: s.payments.publicId, status: s.payments.status }).from(s.payments).where(eq(s.payments.orderId, order.id)).limit(1);
  return { order, payment, owns };
}

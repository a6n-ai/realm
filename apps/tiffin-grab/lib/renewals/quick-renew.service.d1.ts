import { and, eq, gt, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { UNSTARTED } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export type UnpaidRenewal = { publicId: string; deploymentId: string; payPublicId: string | null };

/** The source plan's own food category: an unpaid plan of another category is not its renewal. */
const sameCategoryAs = (planId: SQL | string) =>
  sql`exists (select 1 from plans as np, plans as sp where np.id = orders.plan_id and sp.id = ${planId} and np.food_category = sp.food_category)`;

async function queryUnpaidRenewal(db: Db, userId: string, extra: (SQL | undefined)[]): Promise<UnpaidRenewal | null> {
  const [row] = await db
    .select({
      publicId: s.orders.id,
      deploymentId: s.orders.deploymentId,
      payPublicId: sql<string | null>`(select p.id from payments p where p.order_id = orders.id and p.method = 'stripe' and p.status = 'awaiting_payment' and p.addon_request is null order by p.created_at desc, p.rowid desc limit 1)`,
    })
    .from(s.orders)
    .where(and(eq(s.orders.userId, userId), orderStatusIn(UNSTARTED), ...extra))
    .limit(1);
  return row ?? null;
}

/**
 * Staff: a later order of the source order's customer, in the source order's own organization, that is not a running
 * plan yet (unpaid or waitlisted). The order page links to it so staff do not stack a duplicate.
 */
export async function findUnpaidRenewal(
  db: Db,
  order: { userId: string | null; organizationId: string | null; planId?: string; id?: string; publicId?: string; startDate?: string },
  visible?: Visible,
): Promise<UnpaidRenewal | null> {
  if (order.userId == null) return null;
  if (visible !== undefined && noVisibleOrgs(visible)) return null;
  const excludeId = order.publicId ?? order.id;
  return queryUnpaidRenewal(db, order.userId, [
    order.organizationId == null ? isNull(s.orders.organizationId) : eq(s.orders.organizationId, order.organizationId),
    visible !== undefined ? orgScope(s.orders.organizationId, visible) : undefined,
    excludeId ? ne(s.orders.id, excludeId) : undefined,
    order.startDate ? gt(s.orders.startDate, order.startDate) : undefined,
    order.planId != null ? sameCategoryAs(order.planId) : undefined,
  ]);
}

/** Customer /me/renew: /me skips org resolution, and the owner's userId already scopes the query, so no org filter. */
export function findUnpaidRenewalForOwner(db: Db, userId: string): Promise<UnpaidRenewal | null> {
  return queryUnpaidRenewal(db, userId, []);
}

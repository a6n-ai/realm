// D1 sibling of access.ts. The session and permission lookups stay with the caller and arrive as `Caller`.
import { NotFoundError, ValidationError } from "@foundry/commons";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { REJECTED } from "@/lib/payments/status";
import { planPaymentSql } from "@/lib/payments/status-sql.d1";
import { sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { isPaymentReviewStatus } from "./display-status";

export type StaffTarget = { order: string } | { delivery: string };
/** `staff` is null unless the session is a staff role holding order:read. */
export type Caller = { userId: string | null; staff: { visible: Visible; defaultOrgId: string; canWrite: boolean } | null };

/** Staff may manage their own client's orders; another client's they only view until order:write is opened to them. */
export async function callerIsStaff(db: Db, target: StaffTarget, staff: Caller["staff"]): Promise<boolean> {
  if (!staff) return false;
  if (staff.visible === "all") return true;
  const query = db.select({ organizationId: s.orders.organizationId }).from(s.orders);
  const [row] =
    "order" in target
      ? await query.where(eq(s.orders.id, target.order)).limit(1)
      : await query.innerJoin(s.deliveries, eq(s.deliveries.orderId, s.orders.id)).where(eq(s.deliveries.id, target.delivery)).limit(1);
  if (!row?.organizationId || !sees(staff.visible, row.organizationId)) return false;
  return row.organizationId === staff.defaultOrgId || staff.canWrite;
}

// Not-owned and not-existent both throw the same NotFoundError: no existence oracle for another customer's data.
export async function assertOwnsOrder(db: Db, userId: string, orderId: string): Promise<void> {
  const ref = await orderRefByPublicId(db, orderId);
  if (ref == null || ref.ownerId !== userId) throw new NotFoundError("Subscription not found");
}

export async function assertOwnsDelivery(db: Db, userId: string, deliveryId: string): Promise<void> {
  const [row] = await db
    .select({ ownerId: s.orders.userId })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(eq(s.deliveries.id, deliveryId))
    .limit(1);
  if (!row || row.ownerId !== userId) throw new NotFoundError("Delivery not found");
}

export async function assertCanManageOrder(db: Db, orderId: string, caller: Caller): Promise<void> {
  if (await callerIsStaff(db, { order: orderId }, caller.staff)) return;
  if (caller.userId == null) throw new NotFoundError("Subscription not found");
  await assertOwnsOrder(db, caller.userId, orderId);
}

export async function assertCanManageDelivery(db: Db, deliveryId: string, caller: Caller): Promise<void> {
  if (await callerIsStaff(db, { delivery: deliveryId }, caller.staff)) return;
  if (caller.userId == null) throw new NotFoundError("Delivery not found");
  await assertOwnsDelivery(db, caller.userId, deliveryId);
}

/** True while a payment on the order is unconfirmed or rejected: customer schedule changes wait for staff. */
export async function orderPaymentLocked(db: Db, orderId: string): Promise<boolean> {
  const rows = await db
    .select({ status: s.payments.status })
    .from(s.payments)
    .where(and(eq(s.payments.orderId, orderId), planPaymentSql));
  return rows.some((r) => isPaymentReviewStatus(r.status) || r.status === REJECTED);
}

export async function assertOrderUnlocked(db: Db, orderId: string, staff: Caller["staff"]): Promise<void> {
  if (await callerIsStaff(db, { order: orderId }, staff)) return;
  if (await orderPaymentLocked(db, orderId)) {
    throw new ValidationError("You can edit your plan once we confirm your payment.");
  }
}

export async function orderRefByPublicId(db: Db, orderId: string) {
  const [row] = await db
    .select({ id: s.orders.id, ownerId: s.orders.userId, durationWeeks: s.orders.durationWeeks })
    .from(s.orders)
    .where(eq(s.orders.id, orderId))
    .limit(1);
  return row ?? null;
}

// The order-access checks as the app calls them: the PG names and arguments, with the db and the caller bound here.
import { db } from "@/db/d1/client";
import * as access from "@/lib/orders/access.d1";
import { caller } from "./caller.d1";

export const callerIsStaff = async (target: access.StaffTarget) => access.callerIsStaff(db, target, (await caller()).staff);
export const assertCanManageOrder = async (orderId: string) => access.assertCanManageOrder(db, orderId, await caller());
export const assertCanManageDelivery = async (deliveryId: string) => access.assertCanManageDelivery(db, deliveryId, await caller());
export const assertOrderUnlocked = async (orderId: string) => access.assertOrderUnlocked(db, orderId, (await caller()).staff);
export const assertOwnsOrder = async (orderId: string) => {
  const c = await caller();
  if (!c.userId) throw new (await import("@foundry/commons")).NotFoundError("Subscription not found");
  return access.assertOwnsOrder(db, c.userId, orderId);
};

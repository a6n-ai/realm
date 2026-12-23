import type { AddressSnapshot } from "@foundry/address";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { AddressRetargetError, retargetAddress, type AddressDeps } from "./addresses.d1";

export { AddressRetargetError, retargetAddress, type AddressDeps };

export async function isAddressInUse(db: Db, addressId: string, now = Date.now()): Promise<boolean> {
  const open = (d: { status: string; cutoffAt: number }) => d.status === "scheduled" && !isCutoffPassed(d.cutoffAt, now);
  const direct = (await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt }).from(s.deliveries).where(eq(s.deliveries.addressId, addressId))).filter(open);
  if (direct.length) return true;
  const plans = await db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.addressId, addressId));
  if (!plans.length) return false;
  return (await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt }).from(s.deliveries).where(inArray(s.deliveries.orderId, plans.map((p) => p.id)))).some(open);
}

/** D1 counterpart of `addressHooks`, delegating propagation to `addresses.d1.ts`'s `retargetAddress`. */
export function createAddressHooksD1(db: Db, deps: AddressDeps) {
  return {
    onUpdated: (a: { addressId: string; after: AddressSnapshot }) =>
      retargetAddress(db, deps, { fromAddressId: a.addressId, toAddressId: a.addressId, to: a.after }),
    onArchived: async (a: { addressId: string; defaultAddressId?: string | null; defaultSnapshot?: AddressSnapshot | null }) => {
      if (a.defaultAddressId && a.defaultSnapshot) {
        return retargetAddress(db, deps, { fromAddressId: a.addressId, toAddressId: a.defaultAddressId, to: a.defaultSnapshot });
      }
      return [];
    },
    onDefaultChanged: async (a: { userId: string; fromAddressId?: string | null; toAddressId: string; to: AddressSnapshot }) => {
      const failed = a.fromAddressId && a.fromAddressId !== a.toAddressId
        ? await retargetAddress(db, deps, { fromAddressId: a.fromAddressId, toAddressId: a.toAddressId, to: a.to, plansOnly: true })
        : [];
      await db.update(s.users)
        .set({ addressLine: a.to.addressLine, addressUnit: a.to.addressUnit, city: a.to.city, postalCode: a.to.postalCode, updatedAt: deps.now?.() ?? Date.now() })
        .where(and(eq(s.users.id, a.userId)));
      return failed;
    },
    isInUse: (addressId: string) => isAddressInUse(db, addressId, deps.now?.() ?? Date.now()),
  };
}

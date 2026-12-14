import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { normalizeAddressInput, type AddressInput } from "@foundry/address";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { formatAddressLine } from "@/lib/catalog/address-line";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { addressDropOffQuery, resolveDropOff } from "../address-drop-off.d1";
import type { AddressScope, createAddressServiceD1 } from "@/lib/services/addresses.d1";
import { Calendar } from "./calendar";

const newActivityId = makePublicId("oac");

type Book = Pick<ReturnType<typeof createAddressServiceD1>, "getRow" | "create">;
/** The delivery's zone for a saved address (null = unserved). */
export type ZoneFor = (a: { addressLine: string; city: string; postalCode: string }, orgId: string | null) => Promise<string | null>;

/**
 * Points one delivery at another saved or new address and/or another drop-off. Only a scheduled delivery before its cutoff; a make-up may
 * be re-addressed (the one change make-ups allow). Never reprices. The drop-off picked is saved back onto the address for its next use.
 * Returns the stop for the caller to refresh in OptimoRoute after the commit.
 */
export async function setDeliveryAddress(
  db: Db,
  deliveryId: string,
  pick: { addressId?: string; newAddress?: AddressInput; dropOff?: DropOffValue },
  scope: AddressScope,
  actorId: string | null,
  book: Book,
  zoneFor: ZoneFor,
  now = Date.now(),
): Promise<{ refreshIds: string[] }> {
  const [pre] = await db.all<{ order_id: string }>(sql`SELECT order_id FROM deliveries WHERE id = ${deliveryId}`);
  if (!pre) throw new ValidationError("Delivery not found");
  return withOrderLock(pre.order_id, async (still) => {
    const cal = await Calendar.load(db, pre.order_id, now);
    const row = cal?.get(deliveryId);
    if (!cal || !row) throw new ValidationError("Delivery not found");
    // The scope is the caller's claim about whose address book this is; the order, not the claim, decides whose delivery it is.
    if (cal.order.userId !== scope.userId) throw new ValidationError("Delivery not found");
    if (isCutoffPassed(row.cutoffAt, now)) throw new ValidationError("This delivery is locked — its cutoff has passed");
    if (row.status !== "scheduled") throw new ValidationError(`Cannot re-address a ${row.status} delivery`);

    const dropOff = pick.dropOff ? await resolveDropOff(db, pick.dropOff) : undefined;
    // Deliberately stricter than a new order, which waitlists an unserved postal code: a running plan may not redirect a drop to an
    // address nobody delivers to. Checked before anything is saved, so a refused address never lands in the book.
    const unserved = () => new ValidationError("We don't deliver to that postal code");
    let address: Awaited<ReturnType<Book["getRow"]>> | Awaited<ReturnType<Book["create"]>> | null = null;
    let zoneId: string | null = null;
    if (pick.addressId) {
      address = await book.getRow(scope, pick.addressId);
      zoneId = await zoneFor(address, cal.order.organizationId);
      if (zoneId == null) throw unserved();
    } else if (pick.newAddress) {
      const v = normalizeAddressInput(pick.newAddress);
      zoneId = await zoneFor(v, cal.order.organizationId);
      if (zoneId == null) throw unserved();
      address = await book.create(scope, pick.newAddress, { ifExists: "reuse" });
    }
    // The drop-off belongs to the address: what was picked under it is saved back, new address or not.
    if (address && dropOff) cal.also(addressDropOffQuery(db, scope.userId, address.id, dropOff, now));
    if (address && !(await still())) throw new ValidationError("Cannot re-address a delivery that just changed");

    cal.update(row.id, {
      ...(address ? {
        addressId: address.id,
        fullName: address.fullName ?? cal.order.fullName ?? null,
        addressLine: address.addressLine, addressUnit: address.addressUnit, city: address.city, postalCode: address.postalCode,
        deliveryInstructions: address.deliveryInstructions, zoneId,
      } : {}),
      ...(dropOff ? { deliveryTagId: dropOff.tagId, deliveryStrategyIds: dropOff.strategyIds } : {}),
    });
    cal.also(db.insert(s.orderActivities).values({
      id: newActivityId(), orderId: pre.order_id, deliveryId: row.id, type: "delivery_address_changed", createdBy: actorId, organizationId: cal.order.organizationId,
      note: address ? `${row.deliveryDate} delivery address changed to ${formatAddressLine(address)}` : `${row.deliveryDate} drop-off changed`,
    } as never));
    await cal.commit(still);
    return { refreshIds: [row.publicId] };
  });
}

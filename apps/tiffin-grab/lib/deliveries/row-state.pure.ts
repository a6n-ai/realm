export { ADDRESS_OVERRIDE_COLUMNS, hasAddressOverride, type AddressOverrideRow } from "./address-override";

/** Ids of the rows whose tiffin a make-up or holiday-extra row in `rows` took over (the loaded form of MOVED_AWAY's second half). */
export function handedOnIds<Id>(rows: { makeupForDeliveryId: Id | null; holidayExtraForDeliveryId: Id | null }[]): Set<Id> {
  const ids = new Set<Id>();
  for (const r of rows) for (const id of [r.makeupForDeliveryId, r.holidayExtraForDeliveryId]) if (id != null) ids.add(id);
  return ids;
}

/**
 * The newest two dates that still count as the plan's deliveries: not cancelled, not merged into another trip, and not a day whose
 * tiffin a make-up or holiday-extra row took over. `prior` is what the move window counts from when the newest trip is the one moving.
 */
export function liveDeliveryDates<Id>(rows: { id: Id; status: string; deliveryDate: string; mergedIntoDeliveryId: Id | null; makeupForDeliveryId: Id | null; holidayExtraForDeliveryId: Id | null }[]): { last: string | null; prior: string | null } {
  const handedOn = handedOnIds(rows);
  const dates = [...new Set(rows.filter((r) => r.status !== "cancelled" && r.mergedIntoDeliveryId == null && !handedOn.has(r.id)).map((r) => r.deliveryDate))].sort().reverse();
  return { last: dates[0] ?? null, prior: dates[1] ?? null };
}

export type EffectiveAddressDelivery<Id> = {
  fullName: string | null;
  addressLine: string | null;
  addressUnit: string | null;
  city: string | null;
  postalCode: string | null;
  deliveryInstructions: string | null;
  zoneId: Id | null;
  deliveryTagId: Id | null;
  deliveryStrategyIds: Id[];
};

export type EffectiveAddressOrder<Id> = {
  fullName: string;
  addressLine: string;
  city: string;
  postalCode: string;
  zoneId: Id | null;
  addressUnit?: string | null;
  deliveryInstructions?: string | null;
  deliveryTagId?: Id | null;
  deliveryStrategyIds?: Id[];
};

/** addressLine NULL means "inherit the order's address". */
export function effectiveAddress<Id>(
  d: EffectiveAddressDelivery<Id>,
  order: EffectiveAddressOrder<Id>,
) {
  return d.addressLine === null
    ? {
        fullName: order.fullName, addressLine: order.addressLine, addressUnit: order.addressUnit ?? null, city: order.city,
        postalCode: order.postalCode, deliveryInstructions: order.deliveryInstructions ?? null, zoneId: order.zoneId,
        deliveryTagId: order.deliveryTagId ?? null,
        deliveryStrategyIds: order.deliveryStrategyIds ?? ([] as Id[]),
      }
    : {
        // A saved address may carry no recipient name; the plan's name is still who it is for.
        fullName: d.fullName ?? order.fullName, addressLine: d.addressLine, addressUnit: d.addressUnit, city: d.city!,
        postalCode: d.postalCode!, deliveryInstructions: d.deliveryInstructions, zoneId: d.zoneId,
        // A re-addressed delivery carries its address's own drop-off, or none: the plan's
        // belongs to the plan's address, not this one.
        deliveryTagId: d.deliveryTagId, deliveryStrategyIds: d.deliveryStrategyIds,
      };
}

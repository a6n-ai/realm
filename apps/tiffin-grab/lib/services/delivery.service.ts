import { arrayContains, eq, or } from "drizzle-orm";
import { createDeliveryService } from "@foundry/delivery/service";
import { awsPlaceProvider } from "@foundry/places";
import { db } from "@/db/client";
import { addressTags, deliveryChargeConfigs, deliveryChargeType, deliveryStrategies, deliveryStrategyConnections, deliveryStrategyGroups, deliveryTypes, deliveryZoneTypes, deliveryZones, orders, users, deliveries, customerAddresses } from "@/db/schema";
import { currentUserId } from "@/lib/services/session-service";
import { recordAudit } from "@/lib/identity/audit";
import { awsRegion } from "@/lib/runtime/env";

export type { DeliveryChargeRuleDto, DeliveryChargeRuleInput, DeliveryStrategyGroupInput } from "@foundry/delivery";

const referenced = async (checks: Promise<unknown[]>[]) => (await Promise.all(checks)).some((rows) => rows.length > 0);

const base = createDeliveryService({
  db,
  tables: {
    deliveryZones,
    deliveryTypes,
    deliveryZoneTypes,
    deliveryChargeType,
    deliveryChargeConfigs,
    deliveryStrategyGroups,
    deliveryStrategyConnections,
    deliveryStrategies,
    addressTags,
  },
  // Anything still pointing at it (a plan, a re-addressed delivery, an address's drop-off)
  // means retire, not delete.
  isStrategyInUse: (id) =>
    referenced([
      db.select({ id: orders.id }).from(orders).where(or(eq(orders.deliveryStrategyId, id), arrayContains(orders.deliveryStrategyIds, [id]))).limit(1),
      db.select({ id: users.id }).from(users).where(eq(users.deliveryStrategyId, id)).limit(1),
      db.select({ id: deliveries.id }).from(deliveries).where(or(eq(deliveries.deliveryStrategyId, id), arrayContains(deliveries.deliveryStrategyIds, [id]))).limit(1),
      db.select({ id: customerAddresses.id }).from(customerAddresses).where(or(eq(customerAddresses.deliveryStrategyId, id), arrayContains(customerAddresses.deliveryStrategyIds, [id]))).limit(1),
    ]),
  // A place type still named by an address, plan or delivery is retired, not deleted.
  isTagInUse: (id) =>
    referenced([
      db.select({ id: orders.id }).from(orders).where(eq(orders.deliveryTagId, id)).limit(1),
      db.select({ id: deliveries.id }).from(deliveries).where(eq(deliveries.deliveryTagId, id)).limit(1),
      db.select({ id: customerAddresses.id }).from(customerAddresses).where(eq(customerAddresses.deliveryTagId, id)).limit(1),
    ]),
  isAddressTagInUse: (id) =>
    referenced([
      db.select({ id: orders.id }).from(orders).where(eq(orders.addressTagId, id)).limit(1),
      db.select({ id: users.id }).from(users).where(eq(users.addressTagId, id)).limit(1),
    ]),
  // The map point on the public delivery map, stored with the zone so no page geocodes at render.
  geocodeZone: async (name) => {
    const hit = await awsPlaceProvider({ region: awsRegion() }).resolve({ address: `${name}, Ontario, Canada`, persist: false });
    return hit ? { lat: hit.lat, lng: hit.lng } : null;
  },
  currentUserId,
  audit: async (e) => recordAudit({ ...e, createdBy: await currentUserId() }),
});

/** The shared @foundry/delivery service: zones, types, charges and store origin, org-scoped per call. */
export const deliveryService = {
  ...base,
  // The package matches the config row exactly; a client with no store point of its own uses the shared one.
  getStoreOrigin: async (orgId?: string | null) => (await base.getStoreOrigin(orgId)) ?? (orgId ? base.getStoreOrigin(null) : null),
};

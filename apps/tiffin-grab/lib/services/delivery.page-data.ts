import { deliveryService } from "@/lib/services/delivery.service";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

/** The charges editor's data, for the Delivery page and the catalog's Delivery charges tab. The page guard stays in each app. */
export async function deliveryChargesPageData() {
  const orgId = await resolveRequestOrg();
  const [baseCharge, deliveryStrategies, strategyGroups] = await Promise.all([
    deliveryService.getBaseDeliveryCharge(orgId),
    deliveryService.listDeliveryStrategies({ includeInactive: true, orgId }),
    deliveryService.listDeliveryStrategyGroups({ includeInactive: true, orgId }),
  ]);
  return { baseCharge, deliveryStrategies, strategyGroups };
}

/** The Zones tab: the zone editor's props. */
export async function deliveryZonesPageData() {
  const orgId = await resolveRequestOrg();
  const [zones, types, origin] = await Promise.all([
    deliveryService.listZones({ includeInactive: true, orgId }),
    deliveryService.listTypes({ includeInactive: true, orgId }),
    deliveryService.getStoreOrigin(orgId),
  ]);
  return {
    // Read on the server: the TanStack build inlines no NEXT_PUBLIC_* into the browser.
    mapStyleUrl: process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? null,
    origin,
    zones: zones.map((z) => ({
      publicId: z.publicId!,
      name: z.name,
      radiusKm: z.radiusKm,
      postalPrefixes: z.postalPrefixes,
      slotWindow: z.slotWindow,
      active: z.active,
      typePublicIds: z.types.map((t) => t.publicId!),
    })),
    types: types.map((t) => ({ publicId: t.publicId!, key: t.key, label: t.label, active: t.active })),
  };
}

/** The Delivery types tab. */
export async function deliveryTypesPageData() {
  const types = await deliveryService.listTypes({ includeInactive: true, orgId: await resolveRequestOrg() });
  return {
    types: types.map((t) => ({
      publicId: t.publicId!,
      key: t.key,
      label: t.label,
      description: t.description ?? null,
      requiresAddress: t.requiresAddress,
      requiresSchedule: t.requiresSchedule,
      minSubtotal: t.minSubtotal,
      discountPct: t.discountPct,
      sortOrder: t.sortOrder,
      active: t.active,
    })),
  };
}

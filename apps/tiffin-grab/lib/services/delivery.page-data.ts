import { deliveryService } from "@/lib/services/delivery.service";
import { requireStaffOrg } from "@/lib/auth/org-access";
import { shapeTypesPage, shapeZonesPage } from "./delivery.shape";

/** The charges editor's data, for the Delivery page and the catalog's Delivery charges tab. The page guard stays in each app. */
export async function deliveryChargesPageData() {
  const orgId = await requireStaffOrg();
  const [baseCharge, deliveryStrategies, strategyGroups] = await Promise.all([
    deliveryService.getBaseDeliveryCharge(orgId),
    deliveryService.listDeliveryStrategies({ includeInactive: true, orgId }),
    deliveryService.listDeliveryStrategyGroups({ includeInactive: true, orgId }),
  ]);
  return { baseCharge, deliveryStrategies, strategyGroups };
}

/** The Zones tab: the zone editor's props. */
export async function deliveryZonesPageData() {
  const orgId = await requireStaffOrg();
  const [zones, types, origin] = await Promise.all([
    deliveryService.listZones({ includeInactive: true, orgId }),
    deliveryService.listTypes({ includeInactive: true, orgId }),
    deliveryService.getStoreOrigin(orgId),
  ]);
  return shapeZonesPage(zones, types, origin);
}

/** The Delivery types tab. */
export async function deliveryTypesPageData() {
  return shapeTypesPage(await deliveryService.listTypes({ includeInactive: true, orgId: await requireStaffOrg() }));
}

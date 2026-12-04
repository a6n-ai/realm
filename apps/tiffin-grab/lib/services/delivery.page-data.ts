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

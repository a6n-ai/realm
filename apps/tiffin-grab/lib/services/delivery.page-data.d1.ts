import type { Db } from "@/db/d1/client";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";
import { createDeliveryServiceD1 } from "./delivery.service.d1";
import { shapeTypesPage, shapeZonesPage } from "./delivery.shape";

/** Read-only pages: the service takes no actor or audit hook here. The page guard stays in each app. */
const reads = (db: Db) => createDeliveryServiceD1(db);

export async function deliveryChargesPageDataD1(db: Db) {
  const orgId = await requireStaffOrg();
  const svc = reads(db);
  const [baseCharge, deliveryStrategies, strategyGroups] = await Promise.all([
    svc.getBaseDeliveryCharge(orgId),
    svc.listDeliveryStrategies({ includeInactive: true, orgId }),
    svc.listDeliveryStrategyGroups({ includeInactive: true, orgId }),
  ]);
  return { baseCharge, deliveryStrategies, strategyGroups };
}

export async function deliveryZonesPageDataD1(db: Db) {
  const orgId = await requireStaffOrg();
  const svc = reads(db);
  const [zones, types, origin] = await Promise.all([svc.listZones({ includeInactive: true, orgId }), svc.listTypes({ includeInactive: true, orgId }), svc.getStoreOrigin(orgId)]);
  return shapeZonesPage(zones, types, origin);
}

export async function deliveryTypesPageDataD1(db: Db) {
  return shapeTypesPage(await reads(db).listTypes({ includeInactive: true, orgId: await requireStaffOrg() }));
}

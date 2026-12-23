import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { discountsPageData as discountsD1, mealRulesPageData as mealRulesD1, swapRulesPageData as swapRulesD1, tiffinsPerWeekPageData as tiffinsD1 } from "@/lib/catalog/catalog-rules.page-data.d1";
import { catalogResourcePageData as catalogResourceD1, trialSettingsPageData as trialD1 } from "@/lib/catalog/catalog.page-data.d1";
import { deliveryChargesPageDataD1, deliveryTypesPageDataD1, deliveryZonesPageDataD1 } from "@/lib/services/delivery.page-data.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
/** Catalog and delivery page-data with the same names and arguments as the Postgres page-data files, bound to the signed-in staff member and the Worker's D1 database. */
const visible = async () => resolveSessionVisibleOrgIds(await getSession());
export const tiffinsPerWeekPageData = async () => tiffinsD1(await getAppSettingsD1(db));
export const discountsPageData = async () => {
  const [v, showCoupons, settings] = await Promise.all([visible(), can({ discount: ["read"] }), getAppSettingsD1(db)]);
  return discountsD1(db, v, showCoupons, settings);
};
export const swapRulesPageData = async () => swapRulesD1(db, await visible());
export const mealRulesPageData = async () => mealRulesD1(db, await visible());
export const catalogResourcePageData = async (resource: string, sp: Record<string, string | undefined>) => {
  const [v, settings] = await Promise.all([visible(), getAppSettingsD1(db)]);
  return catalogResourceD1(db, v, resource, sp, settings);
};
export const trialSettingsPageData = async () => {
  const [v, orgId, settings] = await Promise.all([visible(), requireStaffOrg(), getAppSettingsD1(db)]);
  return trialD1(db, v, orgId, settings);
};
export const deliveryChargesPageData = () => deliveryChargesPageDataD1(db);
export const deliveryZonesPageData = () => deliveryZonesPageDataD1(db);
export const deliveryTypesPageData = () => deliveryTypesPageDataD1(db);

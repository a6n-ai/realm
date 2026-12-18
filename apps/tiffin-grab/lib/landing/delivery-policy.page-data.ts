import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { paidDropOff } from "@/lib/landing/live-figures";
import { getAppSettings } from "@/lib/wire/settings.d1";


export async function deliveryPolicyPageData() {
  // Live delivery zones (same source as /locations), so the policy never drifts from where we deliver.
  const [catalog, { currency }] = await Promise.all([loadCatalogSnapshot(), getAppSettings()]);
  const { zones, standingCutoffHour: cutoffHour } = catalog;
  const dropOff = paidDropOff(catalog);
  const areas = zones.filter((z) => z.active).map((z) => z.name).sort((a, b) => a.localeCompare(b));
  return { areas, dropOff, currency, cutoffHour };
}

import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { paidDropOff } from "@/lib/landing/live-figures";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

export async function deliveryPolicyPageDataD1(db: Db) {
  // Live delivery zones (same source as /locations), so the policy never drifts from where we deliver.
  const settings = await getAppSettingsD1(db);
  const catalog = await loadCatalogSnapshotCachedD1(db, settings);
  const { zones, standingCutoffHour: cutoffHour } = catalog;
  const dropOff = paidDropOff(catalog);
  const areas = zones.filter((z) => z.active).map((z) => z.name).sort((a, b) => a.localeCompare(b));
  return { areas, dropOff, currency: settings.currency, cutoffHour };
}

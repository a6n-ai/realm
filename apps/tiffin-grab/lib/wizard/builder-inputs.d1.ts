import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { popularMealSizesByPlan } from "@/lib/catalog/popular-meal-sizes.service.d1";
import { toClientCatalog } from "@/lib/catalog/types";
import { appToday } from "@/lib/dates/start-date";
import { checkoutHolidays } from "@/lib/deliveries/holidays.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { trialFrom } from "@/lib/wizard/builder-inputs.pure";

export { withFirstStart } from "@/lib/wizard/builder-inputs.pure";

/** What every plan-builder surface needs for any visitor: catalog, today, holidays, popular sizes and trial. Public, so popular sizes read every client. */
export async function loadBuilderInputsD1(db: Db, orgId: string | null, now = Date.now()) {
  const settings = await getAppSettingsD1(db, now);
  const [catalog, trialSettings, popular] = await Promise.all([
    loadCatalogSnapshotCachedD1(db, settings, orgId, now),
    getTrialSettingsD1(db, orgId),
    popularMealSizesByPlan(db, "all", orgId, 2, now),
  ]);
  const client = toClientCatalog(catalog);
  const today = appToday(client.timezone, client.cutoffHour, now);
  const holidayNames = await checkoutHolidays(db, today.toISOString().slice(0, 10));
  const holidayDates = Object.keys(holidayNames);
  return { catalog, client, today, holidayDates, holidayNames, popular, trial: trialFrom(trialSettings) };
}

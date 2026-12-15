import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { popularMealSizesByPlan } from "@/lib/catalog/popular-meal-sizes.service.d1";
import { toClientCatalog } from "@/lib/catalog/types";
import { appToday } from "@/lib/dates/start-date";
import { checkoutHolidayDates } from "@/lib/deliveries/holidays.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { trialFrom } from "@/lib/wizard/builder-inputs.pure";

export { withFirstStart } from "@/lib/wizard/builder-inputs.pure";

/** What every plan-builder surface needs for any visitor: catalog, today, holidays, popular sizes and trial. Public, so popular sizes read every client. */
export async function loadBuilderInputsD1(db: Db, orgId: string | null, now = Date.now()) {
  const settings = await getAppSettingsD1(db, now);
  const [catalog, trialSettings, popular] = await Promise.all([
    loadCatalogSnapshotD1(db, settings, orgId, now),
    getTrialSettingsD1(db, orgId),
    popularMealSizesByPlan(db, "all", orgId, 2, now),
  ]);
  const client = toClientCatalog(catalog);
  const today = appToday(client.timezone, client.cutoffHour, now);
  const holidayDates = await checkoutHolidayDates(db, today.toISOString().slice(0, 10));
  return { catalog, client, today, holidayDates, popular, trial: trialFrom(trialSettings) };
}

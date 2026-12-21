import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { toClientCatalog } from "@/lib/catalog/types";
import { checkoutHolidays } from "@/lib/deliveries/holidays.service";
import { popularMealSizesByPlan } from "@/lib/catalog/popular-meal-sizes.service";
import { appToday } from "@/lib/dates/start-date";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { trialFrom } from "@/lib/wizard/builder-inputs.pure";

export { withFirstStart } from "@/lib/wizard/builder-inputs.pure";

// What every plan-builder surface needs that is the same for any visitor: /subscribe, /me/renew and
// quick renew (lib/renewals/quick-renew.service.ts) all build their catalog, today, holidays, popular sizes and trial from this.
export async function loadBuilderInputs(orgId: string | null) {
  const [catalog, trialSettings, popular] = await Promise.all([loadCatalogSnapshot(orgId), getTrialSettings(orgId), popularMealSizesByPlan(orgId)]);
  const client = toClientCatalog(catalog);
  const today = appToday(client.timezone, client.cutoffHour);
  const holidayNames = await checkoutHolidays(today.toISOString().slice(0, 10));
  const holidayDates = Object.keys(holidayNames);
  const trial = trialFrom(trialSettings);
  return { catalog, client, today, holidayDates, holidayNames, popular, trial };
}

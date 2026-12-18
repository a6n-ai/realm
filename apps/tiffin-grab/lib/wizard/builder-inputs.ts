import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { toClientCatalog, type ClientCatalogSnapshot } from "@/lib/catalog/types";
import { checkoutHolidays } from "@/lib/deliveries/holidays.service";
import { popularMealSizesByPlan } from "@/lib/catalog/popular-meal-sizes.service";
import { appToday, earliestPlanStart, frequencyStartDays, planStartDays } from "@/lib/dates/start-date";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import type { WizardSelections } from "@/lib/wizard/selections";
import { todayFor } from "@/lib/dates/order-today";

// What every plan-builder surface needs that is the same for any visitor: /subscribe, /me/renew and
// quick renew (lib/renewals/quick-renew.service.ts) all build their catalog, today, holidays, popular sizes and trial from this.
export async function loadBuilderInputs(orgId: string | null) {
  const [catalog, trialSettings, popular] = await Promise.all([loadCatalogSnapshot(orgId), getTrialSettings(orgId), popularMealSizesByPlan(orgId)]);
  const client = toClientCatalog(catalog);
  const today = appToday(client.timezone, client.cutoffHour);
  const holidayNames = await checkoutHolidays(today.toISOString().slice(0, 10));
  const holidayDates = Object.keys(holidayNames);
  const trial = trialSettings.maxDays != null && trialSettings.maxDays >= 1 && trialSettings.weekdays.length > 0 ? { maxDays: trialSettings.maxDays, weekdays: trialSettings.weekdays } : null;
  return { catalog, client, today, holidayDates, holidayNames, popular, trial };
}

/** The picks with the first start date the plan may take (after `earliestStart`, never a holiday). */
export function withFirstStart(client: ClientCatalogSnapshot, base: WizardSelections, today: Date, earliestStart: string | null, holidayDates: string[]): WizardSelections {
  const plan = client.plans.find((p) => p.key === base.planKey);
  if (!plan) return base;
  const freq = client.frequencies.find((f) => f.key === base.frequencyKey);
  const from = todayFor(today, client, plan.foodCategory);
  return { ...base, startDate: earliestPlanStart(from, freq ? frequencyStartDays(freq) : planStartDays(plan.allowedStartDays), earliestStart, new Set(holidayDates)) };
}

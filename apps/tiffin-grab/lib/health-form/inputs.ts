import "server-only";
import type { PlanType } from "@/db/schema/enums";
import { categoryRules, catalogForCategory, type CategoryRules } from "@/lib/catalog/category-rules";
import { toClientCatalog, type ClientCatalogSnapshot } from "@/lib/catalog/types";
import { healthTrial, type HealthTrial, type ReleasedMealWeek } from "@/lib/health-form/meal-form";
import { releasedMealWeeks } from "@/lib/menu/released-meal-weeks";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { loadBuilderInputs } from "@/lib/wizard/builder-inputs";
import { todayFor } from "@/lib/dates/order-today";

export type HealthFormInputs = {
  client: ClientCatalogSnapshot;
  category: string;
  rules: CategoryRules;
  trial: HealthTrial;
  weeks: ReleasedMealWeek[];
  today: Date;
  holidayDates: string[];
};

/** What the Health form reads on the server. Null when the mode has no plan, so the page can say it is not open. */
export async function loadHealthFormInputs(orgId: string | null, mode: PlanType): Promise<HealthFormInputs | null> {
  const { catalog, today, holidayDates } = await loadBuilderInputs(orgId);
  const category = catalog.plans.find((p) => p.planType === mode)?.foodCategory;
  if (!category) return null;
  const scoped = catalogForCategory(catalog, category);
  const [trialSettings, weeks] = await Promise.all([getTrialSettings(orgId, category), releasedMealWeeks(category, today.toISOString().slice(0, 10))]);
  return {
    client: toClientCatalog(scoped),
    category,
    rules: categoryRules(catalog, category),
    trial: healthTrial(trialSettings),
    weeks,
    today: todayFor(today, catalog, category),
    // Temporary: Mon Dec 14 2026 is not offered until the weekly cutoff setting ships.
    holidayDates: [...holidayDates, "2026-12-14"],
  };
}

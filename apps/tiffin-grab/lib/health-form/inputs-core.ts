import type { PlanType } from "@/db/schema/enums";
import { categoryRules, catalogForCategory, type CategoryRules } from "@/lib/catalog/category-rules";
import { toClientCatalog, type ClientCatalogSnapshot } from "@/lib/catalog/types";
import { healthTrial, type HealthTrial, type ReleasedMealWeek } from "@/lib/health-form/meal-form";
import type { CatalogSnapshot } from "@/lib/catalog/types";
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

export type HealthInputsDeps = {
  loadBuilderInputs: (orgId: string | null) => Promise<{ catalog: CatalogSnapshot; today: Date; holidayDates: string[] }>;
  trialSettings: (orgId: string | null, category: string) => Promise<Parameters<typeof healthTrial>[0]>;
  releasedWeeks: (category: string, fromIso: string) => Promise<ReleasedMealWeek[]>;
};

/** What the Health form reads on the server. Null when the mode has no plan, so the page can say it is not open. */
export function healthInputsWith(deps: HealthInputsDeps) {
  return async function loadHealthFormInputs(orgId: string | null, mode: PlanType): Promise<HealthFormInputs | null> {
    const { catalog, today, holidayDates } = await deps.loadBuilderInputs(orgId);
    const category = catalog.plans.find((p) => p.planType === mode)?.foodCategory;
    if (!category) return null;
    const scoped = catalogForCategory(catalog, category);
    const [trialSettings, weeks] = await Promise.all([deps.trialSettings(orgId, category), deps.releasedWeeks(category, today.toISOString().slice(0, 10))]);
    return {
      client: toClientCatalog(scoped),
      category,
      rules: categoryRules(catalog, category),
      trial: healthTrial(trialSettings),
      weeks,
      today: todayFor(today, catalog, category),
      holidayDates,
    };
  };
}

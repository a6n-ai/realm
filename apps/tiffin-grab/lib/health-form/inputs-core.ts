import type { PlanType } from "@/db/schema/enums";
import { categoryRules, catalogForCategory, type CategoryRules } from "@/lib/catalog/category-rules";
import { dietPlans, listableMealSizes, toClientCatalog, type ClientCatalogSnapshot } from "@/lib/catalog/types";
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

async function categoryInputs(deps: HealthInputsDeps, orgId: string | null, category: string, { catalog, today, holidayDates }: Awaited<ReturnType<HealthInputsDeps["loadBuilderInputs"]>>): Promise<HealthFormInputs> {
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
}

/** What the Health form reads on the server. Null when the mode has no plan, so the page can say it is not open. */
export function healthInputsWith(deps: HealthInputsDeps) {
  return async function loadHealthFormInputs(orgId: string | null, mode: PlanType): Promise<HealthFormInputs | null> {
    const inputs = await deps.loadBuilderInputs(orgId);
    const category = dietPlans(inputs.catalog.plans).find((p) => p.planType === mode)?.foodCategory;
    return category ? categoryInputs(deps, orgId, category, inputs) : null;
  };
}

/** The same inputs for each weekly section on sale (Bowls), one per section. */
export function sectionInputsWith(deps: HealthInputsDeps) {
  return async function loadSectionInputs(orgId: string | null): Promise<HealthFormInputs[]> {
    const inputs = await deps.loadBuilderInputs(orgId);
    const { plans, mealSizes, mealStyles, frequencies } = inputs.catalog;
    const sold = new Set(listableMealSizes(mealSizes).map((m) => m.planKey));
    const open = (mealStyles ?? []).filter((s) => plans.some((p) => p.mealStyle === s.key && sold.has(p.key)) && frequencies.some((f) => f.foodCategory === s.key));
    return Promise.all(open.map((s) => categoryInputs(deps, orgId, s.key, inputs)));
  };
}

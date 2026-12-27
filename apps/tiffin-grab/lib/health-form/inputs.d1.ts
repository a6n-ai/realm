import type { Db } from "@/db/d1/client";
import { dishFactLines, healthDishPhoto, parseDishDescription } from "@/lib/landing/health-dishes.pure";
import { releasedMealWeeks } from "@/lib/menu/released-meal-weeks.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { loadBuilderInputsD1 } from "@/lib/wizard/builder-inputs.d1";
import { healthInputsWith, sectionInputsWith, type HealthInputsDeps } from "./inputs-core";

export type { HealthFormInputs } from "./inputs-core";

const deps = (db: Db): HealthInputsDeps => ({
  loadBuilderInputs: (orgId) => loadBuilderInputsD1(db, orgId),
  trialSettings: (orgId, category) => getTrialSettingsD1(db, orgId, category),
  releasedWeeks: (category, fromIso) => releasedMealWeeks(db, category, fromIso, { parseDishDescription, dishFactLines, healthDishPhoto }),
});

export const loadHealthFormInputsD1 = (db: Db) => healthInputsWith(deps(db));
export const loadSectionInputsD1 = (db: Db) => sectionInputsWith(deps(db));

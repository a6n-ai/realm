import type { Db } from "@/db/d1/client";
import { dishFactLines, healthDishPhoto, parseDishDescription } from "@/lib/landing/health-dishes.pure";
import { releasedMealWeeks } from "@/lib/menu/released-meal-weeks.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { loadBuilderInputsD1 } from "@/lib/wizard/builder-inputs.d1";
import { healthInputsWith } from "./inputs-core";

export type { HealthFormInputs } from "./inputs-core";

export const loadHealthFormInputsD1 = (db: Db) =>
  healthInputsWith({
    loadBuilderInputs: (orgId) => loadBuilderInputsD1(db, orgId),
    trialSettings: (orgId, category) => getTrialSettingsD1(db, orgId, category),
    releasedWeeks: (category, fromIso) => releasedMealWeeks(db, category, fromIso, { parseDishDescription, dishFactLines, healthDishPhoto }),
  });

import "server-only";
import { releasedMealWeeks } from "@/lib/menu/released-meal-weeks";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { loadBuilderInputs } from "@/lib/wizard/builder-inputs";
import { healthInputsWith } from "./inputs-core";

export type { HealthFormInputs } from "./inputs-core";

export const loadHealthFormInputs = healthInputsWith({ loadBuilderInputs, trialSettings: (orgId, category) => getTrialSettings(orgId, category), releasedWeeks: releasedMealWeeks });
